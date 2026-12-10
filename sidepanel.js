// Side panel chat. Pages send requests (selection actions, area captures, context-menu images)
// through the background inbox; everything lands in one thread that survives closing the panel.

const MAX_ATTACHMENTS = 6;
const MAX_SESSION_IMAGES = 4;
const MAX_SESSION_FILES = 3;
const MAX_TEXT_FILE_BYTES = 200 * 1024;
const MAX_IMAGE_SIDE = 1600;
const HISTORY_MESSAGES = 8;
const HISTORY_TEXT_LIMIT = 2000;
const THREAD_KEY = 'panelThread';
const INBOX_KEY = 'panelInbox';
const THREAD_STORAGE_BUDGET = 7 * 1024 * 1024;
const TEXT_FILE_PATTERN = /\.(txt|md|markdown|csv|tsv|json|xml|html?|css|scss|js|mjs|cjs|ts|tsx|jsx|py|java|kt|swift|go|rs|rb|php|c|h|cpp|hpp|cs|sh|zsh|sql|ya?ml|toml|ini|log|srt|vtt)$/i;
const PLACEHOLDER = 'Ask anything...';
const PLACEHOLDER_FOLLOW_UP = 'Ask a follow-up...';
const PLACEHOLDER_WITH_ATTACHMENTS = 'Ask about it, or just send...';

const $ = (id) => document.getElementById(id);
const els = {
  thread: $('thread'),
  start: $('startScreen'),
  messages: $('messages'),
  langLabel: $('langLabel'),
  composer: $('composer'),
  input: $('input'),
  attachments: $('attachments'),
  sendBtn: $('sendBtn'),
  stopBtn: $('stopBtn'),
  notice: $('notice'),
  fileInput: $('fileInput'),
  dropOverlay: $('dropOverlay'),
  settings: $('settings')
};

let settings = { port: '1234', targetLang: 'русский' };
let thread = createThread();
let composerAttachments = [];
let nextId = 1;
let activePort = null;
let activeStreamId = 0;
let streamingMessage = null;
let noticeTimer = 0;
const contentElById = new Map();

function createThread() {
  return { messages: [], originalText: '', sourceType: 'chat', action: 'chat' };
}

function makeId() {
  return `${Date.now().toString(36)}-${nextId++}`;
}

// ---------- Settings ----------

async function loadSettings() {
  settings = await chrome.storage.sync.get({ port: '1234', targetLang: 'русский', provider: 'lmstudio' });
  els.langLabel.textContent = settings.targetLang;
}

function setupSettings() {
  const provider = $('provider');
  const port = $('port');
  const targetLang = $('targetLang');
  const anthropicKey = $('anthropicKey');
  const status = $('settingsStatus');

  const syncProviderFields = () => {
    const isAnthropic = provider.value === 'anthropic';
    $('lmstudioFields').hidden = isAnthropic;
    $('anthropicFields').hidden = !isAnthropic;
  };

  $('openSettings').addEventListener('click', async () => {
    const stored = await chrome.storage.sync.get({ port: '1234', targetLang: 'русский', provider: 'lmstudio' });
    const { anthropicKey: key } = await chrome.storage.local.get({ anthropicKey: '' });
    provider.value = stored.provider;
    port.value = stored.port;
    targetLang.value = stored.targetLang;
    anthropicKey.value = key;
    status.hidden = true;
    syncProviderFields();
    els.settings.hidden = false;
  });
  $('closeSettings').addEventListener('click', () => {
    els.settings.hidden = true;
    els.input.focus();
  });
  provider.addEventListener('change', syncProviderFields);

  $('settingsForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (provider.value === 'anthropic' && !anthropicKey.value.trim()) {
      status.textContent = 'Введи Anthropic API key';
      status.classList.add('error');
      status.hidden = false;
      return;
    }
    await chrome.storage.sync.set({ port: port.value || '1234', targetLang: targetLang.value, provider: provider.value });
    await chrome.storage.local.set({ anthropicKey: anthropicKey.value.trim() });
    status.textContent = '✓ Сохранено';
    status.classList.remove('error');
    status.hidden = false;
    setTimeout(() => {
      status.hidden = true;
    }, 1600);
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'sync') loadSettings();
  });
}

// ---------- Thread persistence (survives closing the panel) ----------

let saveTimer = 0;

function saveThread() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    const snapshot = JSON.parse(JSON.stringify(thread));
    // Keep image data only for the newest images if the thread gets too big for session storage.
    if (JSON.stringify(snapshot).length > THREAD_STORAGE_BUDGET) {
      let kept = 0;
      for (const message of [...snapshot.messages].reverse()) {
        for (const attachment of message.attachments || []) {
          if (attachment.kind !== 'image' || !attachment.dataUrl) continue;
          if (kept < MAX_SESSION_IMAGES) kept++;
          else delete attachment.dataUrl;
        }
      }
    }
    try {
      await chrome.storage.session.set({ [THREAD_KEY]: snapshot });
    } catch (err) {
      console.warn('[Panel] unable to save thread:', err.message);
    }
  }, 250);
}

async function loadThread() {
  const { [THREAD_KEY]: stored } = await chrome.storage.session.get(THREAD_KEY);
  if (stored?.messages) {
    thread = stored;
    // A reply cut off by closing the panel mid-stream has no text: drop it.
    thread.messages = thread.messages.filter((message) => message.role !== 'assistant' || message.text || message.error);
  }
  renderThread();
}

function startNewChat() {
  stopGeneration();
  thread = createThread();
  clearComposerAttachments();
  els.input.value = '';
  resizeInput();
  renderThread();
  saveThread();
  els.input.focus();
}

// ---------- Rendering ----------

function renderMarkdown(el, text) {
  const { marked, DOMPurify } = globalThis;
  if (!marked?.parse || !DOMPurify?.sanitize) {
    el.textContent = text;
    return;
  }
  el.classList.add('md');
  el.innerHTML = DOMPurify.sanitize(marked.parse(text, { gfm: true, breaks: true }));
  el.querySelectorAll('a[href]').forEach((link) => {
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
  });
}

function isScrolledToBottom() {
  const el = els.thread;
  return el.scrollHeight - el.scrollTop - el.clientHeight < 60;
}

function scrollToBottom() {
  els.thread.scrollTop = els.thread.scrollHeight;
}

function renderThread() {
  els.messages.textContent = '';
  contentElById.clear();
  for (const message of thread.messages) els.messages.appendChild(renderMessage(message));
  els.start.hidden = thread.messages.length > 0;
  updatePlaceholder();
  scrollToBottom();
}

function appendMessage(message) {
  thread.messages.push(message);
  els.messages.appendChild(renderMessage(message));
  els.start.hidden = true;
  updatePlaceholder();
  scrollToBottom();
}

function renderMessage(message) {
  const messageEl = document.createElement('div');
  messageEl.className = `message message-${message.role}`;
  if (message.error) messageEl.classList.add('message-error');

  if (message.role === 'user') {
    if (message.attachments?.length) {
      messageEl.appendChild(renderAttachmentList(message.attachments, { removable: false }));
    }
    if (message.tag || message.quote || message.text) {
      const bubble = document.createElement('div');
      bubble.className = 'bubble';
      if (message.tag) {
        const tag = document.createElement('span');
        tag.className = 'bubble-tag';
        tag.textContent = message.tag;
        bubble.appendChild(tag);
      }
      if (message.quote) {
        const quote = document.createElement('div');
        quote.className = 'bubble-quote';
        quote.textContent = message.quote;
        quote.title = message.quote;
        bubble.appendChild(quote);
      }
      if (message.text) {
        const text = document.createElement('div');
        text.className = 'bubble-text';
        text.textContent = message.text;
        bubble.appendChild(text);
      }
      messageEl.appendChild(bubble);
    }
    if (message.pageTitle) {
      const ref = document.createElement('div');
      ref.className = 'page-ref';
      ref.textContent = message.pageTitle;
      ref.title = message.pageUrl || message.pageTitle;
      messageEl.appendChild(ref);
    }
    return messageEl;
  }

  const contentEl = document.createElement('div');
  contentEl.className = 'content';
  contentElById.set(message.id, contentEl);
  if (message.error) {
    showErrorIn(contentEl, message.error);
  } else if (message.text) {
    renderMarkdown(contentEl, message.text);
  } else {
    contentEl.innerHTML = '<span class="thinking">Thinking</span>';
  }
  messageEl.appendChild(contentEl);

  const actions = document.createElement('div');
  actions.className = 'actions';
  const copy = document.createElement('button');
  copy.type = 'button';
  copy.className = 'copy-btn';
  copy.title = 'Copy';
  copy.setAttribute('aria-label', 'Copy answer');
  copy.innerHTML = `
    <svg class="copy" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>
    <svg class="check" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m20 6-11 11-5-5"/></svg>
  `;
  copy.addEventListener('click', async () => {
    if (!message.text) return;
    await navigator.clipboard.writeText(message.text);
    copy.classList.add('copied');
    setTimeout(() => copy.classList.remove('copied'), 1100);
  });
  actions.appendChild(copy);
  messageEl.appendChild(actions);
  return messageEl;
}

function showErrorIn(el, text) {
  el.textContent = '';
  const error = document.createElement('span');
  error.className = 'error';
  error.textContent = text;
  el.appendChild(error);
}

function updatePlaceholder() {
  els.input.placeholder = composerAttachments.length
    ? PLACEHOLDER_WITH_ATTACHMENTS
    : (thread.messages.length ? PLACEHOLDER_FOLLOW_UP : PLACEHOLDER);
  resizeInput();
}

// Grow with the typed text only. An empty field stays one line: measuring the placeholder
// gives a huge height when the panel is still narrow while it opens.
function resizeInput() {
  const input = els.input;
  if (!input.value) {
    input.style.height = '';
    input.style.overflowY = 'hidden';
    return;
  }
  input.style.height = 'auto';
  const max = 240;
  input.style.height = Math.min(input.scrollHeight, max) + 'px';
  input.style.overflowY = input.scrollHeight > max ? 'auto' : 'hidden';
}

function openImageViewer(src) {
  const viewer = document.createElement('div');
  viewer.className = 'viewer';
  const img = document.createElement('img');
  img.src = src;
  viewer.appendChild(img);
  viewer.addEventListener('click', () => viewer.remove());
  document.body.appendChild(viewer);
}

// ---------- Streaming ----------

function setStreaming(streaming) {
  document.body.classList.toggle('streaming', streaming);
  els.sendBtn.hidden = streaming;
  els.stopBtn.hidden = !streaming;
}

function stopGeneration() {
  if (!activePort) return;
  activeStreamId++;
  try {
    activePort.disconnect();
  } catch {
    // already closed
  }
  activePort = null;
  finishStream();
}

function finishStream() {
  if (streamingMessage && !streamingMessage.text && !streamingMessage.error) {
    streamingMessage.error = 'Stopped.';
    const el = contentElById.get(streamingMessage.id);
    if (el) showErrorIn(el, streamingMessage.error);
    el?.closest('.message')?.classList.add('message-error');
  }
  streamingMessage = null;
  setStreaming(false);
  saveThread();
}

function failStream(message, error) {
  message.error = error;
  const el = contentElById.get(message.id);
  if (el) {
    showErrorIn(el, error);
    el.closest('.message')?.classList.add('message-error');
  }
}

async function runTurn(userMessage, payload) {
  stopGeneration();
  await loadSettings();
  appendMessage(userMessage);
  const assistant = { id: makeId(), role: 'assistant', text: '' };
  appendMessage(assistant);
  saveThread();

  const streamId = ++activeStreamId;
  streamingMessage = assistant;
  setStreaming(true);

  let port;
  try {
    port = chrome.runtime.connect({ name: 'translator' });
  } catch (err) {
    failStream(assistant, err.message || 'Unable to reach the extension.');
    finishStream();
    return;
  }
  activePort = port;

  port.onMessage.addListener((msg) => {
    if (streamId !== activeStreamId) return;
    if (msg.action === 'chunk') {
      const pinned = isScrolledToBottom();
      assistant.text += msg.text;
      const el = contentElById.get(assistant.id);
      if (el) renderMarkdown(el, assistant.text);
      if (pinned) scrollToBottom();
    } else if (msg.action === 'done') {
      if (!assistant.text.trim()) failStream(assistant, 'Empty model response');
      activePort = null;
      finishStream();
    } else if (msg.action === 'error') {
      failStream(assistant, msg.error || 'Unknown error');
      activePort = null;
      finishStream();
    }
  });
  port.onDisconnect.addListener(() => {
    if (streamId !== activeStreamId) return;
    if (!assistant.text && !assistant.error) {
      failStream(assistant, chrome.runtime.lastError?.message || 'Connection closed');
    }
    activePort = null;
    finishStream();
  });

  port.postMessage({ ...payload, lmPort: settings.port, targetLang: settings.targetLang });
}

// ---------- Context for follow-ups ----------

function sessionImages() {
  const images = [];
  for (const message of thread.messages) {
    for (const attachment of message.attachments || []) {
      if (attachment.kind === 'image' && attachment.dataUrl?.startsWith('data:')) images.push(attachment.dataUrl);
    }
  }
  return images.slice(-MAX_SESSION_IMAGES);
}

function sessionFiles() {
  const files = [];
  for (const message of thread.messages) {
    for (const attachment of message.attachments || []) {
      if (attachment.kind === 'file') files.push({ name: attachment.name, text: attachment.text });
    }
  }
  return files.slice(-MAX_SESSION_FILES);
}

function describeForHistory(message) {
  if (message.role === 'assistant') return message.text || '';
  const parts = [];
  if (message.tag) parts.push(`[${message.tag}]`);
  if (message.quote) parts.push(message.quote);
  if (message.text) parts.push(message.text);
  if (message.attachments?.length) parts.push(`[attached: ${message.attachments.map((item) => item.name).join(', ')}]`);
  const text = parts.join(' ');
  return text.length > HISTORY_TEXT_LIMIT ? `${text.slice(0, HISTORY_TEXT_LIMIT)}…` : text;
}

function buildHistory(beforeMessages) {
  return beforeMessages
    .filter((message) => !message.error && (message.role === 'user' || message.text))
    .slice(-HISTORY_MESSAGES)
    .map((message) => ({ role: message.role, content: describeForHistory(message) }));
}

async function getActivePageInfo() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    return { tab, pageTitle: tab?.title || '', pageUrl: tab?.url || '' };
  } catch {
    return { tab: null, pageTitle: '', pageUrl: '' };
  }
}

// ---------- Sending from the composer ----------

function defaultQuestion(attachments) {
  return attachments.some((item) => item.kind === 'image')
    ? 'Extract all readable text from the attached image(s). If there is no text, describe what is shown.'
    : 'Summarize the attached file(s).';
}

async function handleSubmit(e) {
  e?.preventDefault();
  if (activePort) return;

  const text = els.input.value.trim();
  const attachments = composerAttachments.slice();
  if (!text && !attachments.length) return;

  const page = await getActivePageInfo();
  const history = buildHistory(thread.messages);
  const lastAnswer = [...thread.messages].reverse().find((message) => message.role === 'assistant' && message.text)?.text || '';

  els.input.value = '';
  clearComposerAttachments();

  const userMessage = { id: makeId(), role: 'user', text, attachments };
  const question = text || defaultQuestion(attachments);

  // The model sees the session's recent images and files on every turn, including this one's.
  const images = [...sessionImages(), ...attachments.filter((item) => item.kind === 'image').map((item) => item.dataUrl)].slice(-MAX_SESSION_IMAGES);
  const files = [...sessionFiles(), ...attachments.filter((item) => item.kind === 'file').map(({ name, text: fileText }) => ({ name, text: fileText }))].slice(-MAX_SESSION_FILES);

  await runTurn(userMessage, {
    action: 'chat',
    question,
    images,
    files,
    context: {
      sourceType: thread.sourceType,
      action: thread.action,
      originalText: thread.originalText,
      lastAnswer,
      pageTitle: page.pageTitle,
      pageUrl: page.pageUrl,
      history
    }
  });
}

// ---------- Requests coming from pages ----------

const TEXT_ACTION_LABELS = { translate: 'Translate', explain: 'Explain', summarize: 'Summarize' };

function captureActionRequest(action, targetLang) {
  if (action === 'translate') {
    return {
      label: 'Translate',
      prompt: `Translate all visible text in this screenshot to ${targetLang}. Return only the translation, preserving line breaks and simple structure.`
    };
  }
  if (action === 'explain') {
    return {
      label: 'Explain',
      prompt: `Explain what is shown in this screenshot, in ${targetLang}, in plain words.
Start with one sentence: what this is (e.g. an app screen, a chart, a document, code, a photo) and its purpose.
Then briefly cover what matters: key elements, data or text and what they mean, and what the user can do here if it is an interface.
Keep it short for simple images; use a few short bullet points for complex ones. Do not just list every piece of text.`
    };
  }
  return { label: 'Extract text', prompt: '' };
}

async function imageUrlToDataUrl(url) {
  if (url.startsWith('data:')) return url;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return blobToScaledDataUrl(await res.blob());
}

async function handlePageRequest(request) {
  await loadSettings();
  const page = { pageTitle: request.pageTitle || '', pageUrl: request.pageUrl || '' };

  if (request.type === 'error') {
    showNotice(request.message || 'Something went wrong on the page.');
    return;
  }

  if (request.type === 'attach') {
    addComposerAttachment(makeImageAttachment(request.imageUrl, 'Screenshot'));
    els.input.focus();
    return;
  }

  if (request.type === 'text') {
    thread.sourceType = 'text';
    thread.action = request.action;
    thread.originalText = request.text;
    await runTurn(
      { id: makeId(), role: 'user', tag: TEXT_ACTION_LABELS[request.action] || 'Translate', quote: request.text, ...page },
      { action: request.action, text: request.text }
    );
    return;
  }

  if (request.type === 'capture') {
    const image = makeImageAttachment(request.imageUrl, 'Screenshot');
    if (request.action === 'custom') {
      addComposerAttachment(image);
      els.input.focus();
      return;
    }
    const { label, prompt } = captureActionRequest(request.action, settings.targetLang);
    thread.sourceType = 'capture';
    thread.action = 'captureArea';
    await runTurn(
      { id: makeId(), role: 'user', tag: `Screenshot · ${label}`, attachments: [image], ...page },
      { action: 'captureArea', imageUrl: request.imageUrl, prompt }
    );
    return;
  }

  if (request.type === 'image') {
    let dataUrl = '';
    try {
      dataUrl = await imageUrlToDataUrl(request.srcUrl);
    } catch (err) {
      console.warn('[Panel] unable to load image for preview:', err.message);
    }
    thread.sourceType = 'image';
    thread.action = 'translateImage';
    await runTurn(
      { id: makeId(), role: 'user', tag: 'Translate image', attachments: [makeImageAttachment(dataUrl || request.srcUrl, 'Image')], ...page },
      { action: 'translateImage', imageUrl: request.srcUrl }
    );
  }
}

// The background appends requests to session storage; take them in order and remove only those.
let inboxBusy = false;
async function drainInbox() {
  if (inboxBusy) return;
  inboxBusy = true;
  try {
    for (;;) {
      const { [INBOX_KEY]: items = [] } = await chrome.storage.session.get(INBOX_KEY);
      if (!items.length) break;
      const takenIds = new Set(items.map((item) => item.id));
      const { [INBOX_KEY]: latest = [] } = await chrome.storage.session.get(INBOX_KEY);
      await chrome.storage.session.set({ [INBOX_KEY]: latest.filter((item) => !takenIds.has(item.id)) });
      for (const item of items) {
        try {
          await handlePageRequest(item);
        } catch (err) {
          console.warn('[Panel] request failed:', err.message);
        }
      }
    }
  } finally {
    inboxBusy = false;
  }
}

// ---------- Area capture from the panel ----------

function isMissingReceiverError(message = '') {
  return /Receiving end does not exist|Could not establish connection/i.test(message);
}

async function ensureContentScript(tab) {
  if (!/^https?:|^file:/.test(tab?.url || '')) {
    throw new Error('Capture works only on regular web pages.');
  }
  await chrome.scripting.insertCSS({ target: { tabId: tab.id }, files: ['content.css'] });
  await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] });
}

async function sendToTab(tab, message) {
  try {
    return await chrome.tabs.sendMessage(tab.id, message);
  } catch (err) {
    if (!isMissingReceiverError(err.message)) throw err;
    await ensureContentScript(tab);
    return chrome.tabs.sendMessage(tab.id, message);
  }
}

async function startCapture() {
  try {
    const { tab } = await getActivePageInfo();
    if (!tab?.id) throw new Error('No active tab.');
    await sendToTab(tab, { action: 'startAreaCapture', mode: 'attach' });
  } catch (err) {
    showNotice(err.message || 'Unable to start capture.');
  }
}

// ---------- Composer attachments ----------

function makeImageAttachment(dataUrl, name) {
  return { id: makeId(), kind: 'image', name, dataUrl };
}

function isTextFile(file) {
  return file.type.startsWith('text/')
    || /^application\/(json|xml|javascript|x-sh|x-yaml|sql)/.test(file.type)
    || TEXT_FILE_PATTERN.test(file.name);
}

// Downscale big images so requests stay small; local vision models choke on huge inputs.
async function blobToScaledDataUrl(blob) {
  const bitmap = await createImageBitmap(blob);
  const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return blob.type === 'image/jpeg' ? canvas.toDataURL('image/jpeg', 0.9) : canvas.toDataURL('image/png');
}

async function addFiles(files) {
  for (const file of files) {
    if (composerAttachments.length >= MAX_ATTACHMENTS) {
      showNotice(`Up to ${MAX_ATTACHMENTS} attachments per message.`);
      return;
    }
    try {
      if (file.type.startsWith('image/')) {
        addComposerAttachment(makeImageAttachment(await blobToScaledDataUrl(file), file.name || 'Image'));
      } else if (isTextFile(file)) {
        if (file.size > MAX_TEXT_FILE_BYTES) {
          showNotice(`${file.name} is too large (max ${Math.round(MAX_TEXT_FILE_BYTES / 1024)} KB).`);
          continue;
        }
        addComposerAttachment({ id: makeId(), kind: 'file', name: file.name, size: file.size, text: await file.text() });
      } else {
        showNotice(`${file.name}: only images and text files are supported.`);
      }
    } catch {
      showNotice(`Unable to read ${file.name || 'file'}.`);
    }
  }
}

function addComposerAttachment(attachment) {
  if (composerAttachments.length >= MAX_ATTACHMENTS) {
    showNotice(`Up to ${MAX_ATTACHMENTS} attachments per message.`);
    return;
  }
  composerAttachments.push(attachment);
  renderComposerAttachments();
}

function clearComposerAttachments() {
  composerAttachments = [];
  renderComposerAttachments();
}

function renderComposerAttachments() {
  els.attachments.textContent = '';
  els.attachments.hidden = !composerAttachments.length;
  if (composerAttachments.length) {
    els.attachments.appendChild(renderAttachmentList(composerAttachments, { removable: true }));
  }
  updatePlaceholder();
}

function formatFileSize(bytes = 0) {
  return bytes < 1024 ? `${bytes} B` : `${Math.round(bytes / 1024)} KB`;
}

function renderAttachmentList(attachments, { removable }) {
  const list = document.createElement('div');
  list.className = 'attachment-list';

  for (const attachment of attachments) {
    const item = document.createElement('div');
    item.className = `attachment attachment-${attachment.kind}`;
    item.title = attachment.name;

    if (attachment.kind === 'image') {
      if (attachment.dataUrl) {
        const img = document.createElement('img');
        img.alt = attachment.name;
        img.src = attachment.dataUrl;
        if (!removable) img.addEventListener('click', () => openImageViewer(attachment.dataUrl));
        item.appendChild(img);
      } else {
        item.classList.add('attachment-missing');
        item.textContent = 'Image';
      }
    } else {
      item.innerHTML = `
        <span class="file-icon" aria-hidden="true"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/></svg></span>
        <span class="file-meta"><span class="file-name"></span><span class="file-size"></span></span>
      `;
      item.querySelector('.file-name').textContent = attachment.name;
      item.querySelector('.file-size').textContent = formatFileSize(attachment.size);
    }

    if (removable) {
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'attachment-remove';
      remove.title = 'Remove';
      remove.setAttribute('aria-label', `Remove ${attachment.name}`);
      remove.innerHTML = '<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>';
      remove.addEventListener('click', () => {
        composerAttachments = composerAttachments.filter((entry) => entry.id !== attachment.id);
        renderComposerAttachments();
      });
      item.appendChild(remove);
    }
    list.appendChild(item);
  }
  return list;
}

function showNotice(message) {
  els.notice.textContent = message;
  els.notice.hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => {
    els.notice.hidden = true;
  }, 4000);
}

// ---------- Export ----------

function exportThread() {
  if (!thread.messages.length) return;
  const lines = ['# Translator chat', ''];
  for (const message of thread.messages) {
    if (message.role === 'user') {
      const head = message.tag ? `**You · ${message.tag}**` : '**You**';
      lines.push(head);
      if (message.quote) lines.push(message.quote.split('\n').map((line) => `> ${line}`).join('\n'));
      if (message.text) lines.push(message.text);
      if (message.attachments?.length) lines.push(`_Attachments: ${message.attachments.map((item) => item.name).join(', ')}_`);
    } else {
      lines.push('**Assistant**', message.text || message.error || '');
    }
    lines.push('');
  }
  const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `translator-chat-${Date.now()}.md`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---------- Wiring ----------

function setupComposer() {
  els.composer.addEventListener('submit', handleSubmit);
  els.input.addEventListener('input', resizeInput);
  // Wrapped lines change when the panel is resized.
  let composerWidth = 0;
  new ResizeObserver(([entry]) => {
    const width = Math.round(entry.contentRect.width);
    if (width === composerWidth) return;
    composerWidth = width;
    resizeInput();
  }).observe(els.composer);
  els.input.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
    e.preventDefault();
    handleSubmit();
  });
  els.input.addEventListener('paste', (e) => {
    const files = [...(e.clipboardData?.files || [])];
    if (!files.length) return;
    e.preventDefault();
    addFiles(files);
  });
  els.stopBtn.addEventListener('click', stopGeneration);
  $('attachBtn').addEventListener('click', () => els.fileInput.click());
  $('captureBtn').addEventListener('click', startCapture);
  els.fileInput.addEventListener('change', () => {
    addFiles([...els.fileInput.files]);
    els.fileInput.value = '';
  });
  $('newChat').addEventListener('click', startNewChat);
  $('exportChat').addEventListener('click', exportThread);
  els.start.addEventListener('click', (e) => {
    const starter = e.target.closest('[data-starter]')?.dataset.starter;
    if (starter === 'capture') startCapture();
    if (starter === 'attach') els.fileInput.click();
    if (starter === 'paste') els.input.focus();
  });

  let dragDepth = 0;
  const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
  document.addEventListener('dragenter', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    dragDepth++;
    els.dropOverlay.hidden = false;
  });
  document.addEventListener('dragover', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  });
  document.addEventListener('dragleave', (e) => {
    if (!hasFiles(e)) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (!dragDepth) els.dropOverlay.hidden = true;
  });
  document.addEventListener('drop', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    dragDepth = 0;
    els.dropOverlay.hidden = true;
    addFiles([...e.dataTransfer.files]);
  });
}

async function init() {
  setupSettings();
  setupComposer();
  await loadSettings();
  await loadThread();
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'session' && changes[INBOX_KEY]?.newValue?.length) drainInbox();
  });
  await drainInbox();
  els.input.focus();
}

init();
