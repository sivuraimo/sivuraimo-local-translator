async function ensureDefaultSettings() {
  const settings = await chrome.storage.sync.get(['port', 'targetLang']);
  const defaults = {};

  if (!settings.port) defaults.port = '1234';
  if (!settings.targetLang) defaults.targetLang = 'русский';

  if (Object.keys(defaults).length) {
    await chrome.storage.sync.set(defaults);
  }
}

// The toolbar icon opens the chat side panel (settings live inside the panel).
function enablePanelOnActionClick() {
  chrome.sidePanel?.setPanelBehavior({ openPanelOnActionClick: true })
    .catch((err) => console.warn('[Translator] setPanelBehavior failed:', err.message));
}

enablePanelOnActionClick();

// sidePanel.open() only works in response to a user action, so call it synchronously
// from the click's message handler, before any await.
function openPanel(windowId) {
  if (windowId == null) return;
  chrome.sidePanel.open({ windowId })
    .catch((err) => console.warn('[Translator] unable to open side panel:', err.message));
}

// Requests from pages wait in session storage until the panel picks them up, so they are not
// lost while the panel is still loading or closed.
async function pushPanelRequest(request) {
  const { panelInbox = [] } = await chrome.storage.session.get('panelInbox');
  panelInbox.push({ ...request, id: `${Date.now()}-${Math.random().toString(36).slice(2)}` });
  await chrome.storage.session.set({ panelInbox });
}

function createContextMenus() {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: 'translate-image',
      title: 'Translate image',
      contexts: ['image']
    });
    chrome.contextMenus.create({
      id: 'capture-area',
      title: 'Capture area…',
      contexts: ['page', 'selection', 'link', 'image']
    });
  });
}

chrome.runtime.onInstalled.addListener(() => {
  ensureDefaultSettings();
  createContextMenus();
});

chrome.runtime.onStartup.addListener(() => {
  createContextMenus();
});

async function startCaptureInTab(tab) {
  if (!tab?.id) return;
  const message = { action: 'startAreaCapture' };
  try {
    await chrome.tabs.sendMessage(tab.id, message);
  } catch (err) {
    if (!/Receiving end does not exist|Could not establish connection/i.test(err.message)) throw err;
    // Tabs opened before the extension was installed or reloaded have no content script yet.
    await chrome.scripting.insertCSS({ target: { tabId: tab.id }, files: ['content.css'] });
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] });
    await chrome.tabs.sendMessage(tab.id, message);
  }
}

chrome.commands.onCommand.addListener((command, tab) => {
  if (command !== 'capture-area') return;
  startCaptureInTab(tab).catch((err) => console.warn('[Translator] capture failed to start:', err.message));
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === 'capture-area') {
    startCaptureInTab(tab).catch((err) => console.warn('[Translator] capture failed to start:', err.message));
    return;
  }
  if (info.menuItemId !== 'translate-image' || !info.srcUrl || !tab) return;

  openPanel(tab.windowId);
  pushPanelRequest({ type: 'image', srcUrl: info.srcUrl, pageTitle: tab.title || '', pageUrl: tab.url || '' });
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === 'openSidePanel') {
    openPanel(sender?.tab?.windowId);
    sendResponse({ ok: true });
    return false;
  }

  if (message.action === 'panelRequest') {
    if (message.open) openPanel(sender?.tab?.windowId);
    pushPanelRequest({
      ...message.request,
      pageTitle: sender?.tab?.title || '',
      pageUrl: sender?.tab?.url || ''
    }).then(() => sendResponse({ ok: true }), (err) => sendResponse({ error: err.message }));
    return true;
  }

  if (message.action === 'captureAreaImage') {
    (async () => {
      try {
        const imageUrl = await captureVisibleAreaImage({
          windowId: sender?.tab?.windowId,
          rect: message.rect,
          devicePixelRatio: message.devicePixelRatio
        });
        sendResponse({ imageUrl });
      } catch (err) {
        sendResponse({ error: normalizeErrorMessage(err) });
      }
    })();

    return true;
  }

  if (message.action !== 'getSettings') return false;

  chrome.storage.sync.get({ port: '1234', targetLang: 'русский' }, (settings) => {
    const err = chrome.runtime.lastError;
    if (err) {
      sendResponse({ error: err.message });
      return;
    }

    sendResponse(settings);
  });

  return true;
});

function isVisionUnsupportedError(message) {
  return /image|vision|multimodal|content type|unsupported|invalid content/i.test(message)
    && /unsupported|not support|does not support|invalid|expected.*string/i.test(message);
}

function normalizeErrorMessage(err) {
  const message = err?.message || String(err);
  if (message.includes('Failed to fetch')) {
    return 'Model server is unreachable. For LM Studio check Local Server, for Anthropic check your connection.';
  }
  if (/HTTP 401|authentication_error|invalid x-api-key/i.test(message)) {
    return 'Invalid Anthropic API key. Check it in the extension popup.';
  }
  if (isVisionUnsupportedError(message)) {
    return 'This model does not support images. Load a vision model in LM Studio.';
  }
  return message;
}

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';

  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode.apply(null, chunk);
  }

  return btoa(binary);
}

function dataUrlToBase64(dataUrl) {
  const commaIndex = dataUrl.indexOf(',');
  return commaIndex === -1 ? dataUrl : dataUrl.slice(commaIndex + 1);
}

function getImageMime(contentType) {
  const mime = contentType.split(';')[0].trim().toLowerCase();
  return mime.startsWith('image/') ? mime : 'image/png';
}

async function blobToDataUrl(blob, mimeOverride) {
  const buffer = await blob.arrayBuffer();
  const mime = mimeOverride || getImageMime(blob.type || 'image/png');
  return `data:${mime};base64,${arrayBufferToBase64(buffer)}`;
}

async function normalizeImageBlobToPngDataUrl(blob) {
  if (typeof createImageBitmap !== 'function' || typeof OffscreenCanvas === 'undefined') {
    return null;
  }

  const bitmap = await createImageBitmap(blob);
  const maxSide = 1600;
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d');

  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  const pngBlob = await canvas.convertToBlob({ type: 'image/png' });
  return blobToDataUrl(pngBlob, 'image/png');
}

async function imageUrlToPayloads(srcUrl) {
  const res = await fetch(srcUrl);
  if (!res.ok) throw new Error(`Image fetch failed: HTTP ${res.status}`);

  const contentType = getImageMime(res.headers.get('content-type') || 'image/png');
  const blob = await res.blob();
  const originalDataUrl = srcUrl.startsWith('data:')
    ? srcUrl
    : await blobToDataUrl(blob, contentType);
  const payloads = [];

  try {
    const pngDataUrl = await normalizeImageBlobToPngDataUrl(blob);
    if (pngDataUrl) payloads.push(pngDataUrl);
  } catch (err) {
    console.warn('[Translator] image normalization failed:', err.message);
  }

  payloads.push(originalDataUrl, dataUrlToBase64(originalDataUrl));
  return [...new Set(payloads)];
}

async function cropDataUrlToPngDataUrl(dataUrl, rect, devicePixelRatio = 1) {
  const response = await fetch(dataUrl);
  const blob = await response.blob();
  const bitmap = await createImageBitmap(blob);

  const scale = devicePixelRatio || 1;
  const cropX = Math.max(0, Math.round(rect.left * scale));
  const cropY = Math.max(0, Math.round(rect.top * scale));
  const cropWidth = Math.max(1, Math.round(rect.width * scale));
  const cropHeight = Math.max(1, Math.round(rect.height * scale));
  const width = Math.max(1, Math.min(cropWidth, bitmap.width - cropX));
  const height = Math.max(1, Math.min(cropHeight, bitmap.height - cropY));
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d');

  ctx.drawImage(bitmap, cropX, cropY, width, height, 0, 0, width, height);
  bitmap.close();

  const pngBlob = await canvas.convertToBlob({ type: 'image/png' });
  return blobToDataUrl(pngBlob, 'image/png');
}

async function captureVisibleAreaImage({ port, windowId, rect, devicePixelRatio }) {
  windowId = windowId ?? port?.sender?.tab?.windowId;
  if (windowId == null) {
    throw new Error('Unable to determine the active window for capture.');
  }

  const screenshot = await chrome.tabs.captureVisibleTab(windowId, { format: 'png' });
  return cropDataUrlToPngDataUrl(screenshot, rect, devicePixelRatio);
}

const ANTHROPIC_MODEL = 'claude-haiku-5-5';
const ANTHROPIC_API_URL = 'https://api.anthropic.com/v1/messages';
const ANTHROPIC_VERSION = '2026-10-21';

async function getProviderSettings() {
  const { provider } = await chrome.storage.sync.get({ provider: 'lmstudio' });
  const { anthropicKey } = await chrome.storage.local.get({ anthropicKey: '' });
  return { provider, anthropicKey };
}

function stripNoThink(text) {
  return typeof text === 'string' ? text.replace(/^\/no_think\n?/, '') : text;
}

function toAnthropicImageBlock(url) {
  const match = /^data:([^;,]+);base64,(.*)$/s.exec(url);
  return {
    type: 'image',
    source: {
      type: 'base64',
      media_type: match ? match[1] : 'image/png',
      data: match ? match[2] : url
    }
  };
}

function toAnthropicContent(content) {
  if (typeof content === 'string') return stripNoThink(content);

  return content.map((part) => {
    if (part.type === 'image_url') return toAnthropicImageBlock(part.image_url.url);
    return { type: 'text', text: stripNoThink(part.text) };
  });
}

function toAnthropicBody(body) {
  const system = body.messages
    .filter((message) => message.role === 'system')
    .map((message) => message.content)
    .join('\n\n');
  const messages = body.messages
    .filter((message) => message.role !== 'system')
    .map((message) => ({ role: message.role, content: toAnthropicContent(message.content) }));

  return {
    model: ANTHROPIC_MODEL,
    max_tokens: 4096,
    output_config: { effort: 'low' },
    ...(system ? { system } : {}),
    messages,
    stream: true
  };
}

async function postAnthropicCompletion({ apiKey, body }) {
  if (!apiKey) throw new Error('Anthropic API key is not set. Add it in the extension popup.');

  return fetch(ANTHROPIC_API_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': ANTHROPIC_VERSION,
      'anthropic-dangerous-direct-browser-access': 'true'
    },
    body: JSON.stringify(toAnthropicBody(body))
  });
}

async function postChatCompletion({ lmPort, body }) {
  const { provider, anthropicKey } = await getProviderSettings();
  const res = provider === 'anthropic'
    ? await postAnthropicCompletion({ apiKey: anthropicKey, body })
    : await fetch(`http://127.0.0.1:${lmPort}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });

  if (!res.ok) {
    const errorText = await res.text().catch(() => '');
    throw new Error(`HTTP ${res.status}: ${res.statusText}${errorText ? ` - ${errorText}` : ''}`);
  }

  return res;
}

function buildTranslationBody({ targetLang, text }) {
  return {
    model: 'qwen/qwen3.5-9b',
    messages: [
      {
        role: 'system',
        content: `Ты переводчик. Переводи текст на ${targetLang}. Отвечай ТОЛЬКО переводом, без пояснений, без кавычек.`
      },
      { role: 'user', content: '/no_think\n' + text }
    ],
    temperature: 0.3,
    max_tokens: 2000,
    stream: true
  };
}

function buildExplainBody({ targetLang, text }) {
  return {
    model: 'qwen/qwen3.5-9b',
    messages: [
      {
        role: 'system',
        content: `Ты объясняешь выделенный пользователем текст на ${targetLang}.
Пиши простыми словами и не переводи дословно.
Если текст короткий или простой — отвечай кратко одним абзацем.
Если текст сложный — дай структурированное объяснение:
- Коротко: главная мысль.
- Что это значит: смысл простыми словами.
- Термины: поясни только реально важные термины, если они есть.
- Важный нюанс: укажи условие, риск, ограничение или скрытый смысл, если он есть.
Не выдумывай факты вне данного текста. Не используй markdown-таблицы.`
      },
      { role: 'user', content: '/no_think\nОбъясни этот текст:\n\n' + text }
    ],
    temperature: 0.3,
    max_tokens: 2000,
    stream: true
  };
}

function buildSummarizeBody({ targetLang, text }) {
  return {
    model: 'qwen/qwen3.5-9b',
    messages: [
      {
        role: 'system',
        content: `Ты кратко пересказываешь выделенный пользователем текст на ${targetLang}.
Сохраняй только важные мысли и выводы.
Если текст короткий — ответь 1-2 предложениями.
Если текст длинный — используй структуру:
- Summary: краткое резюме.
- Key points: основные пункты.
Не добавляй факты, которых нет в тексте. Не используй markdown-таблицы.`
      },
      { role: 'user', content: '/no_think\nСделай краткое резюме этого текста:\n\n' + text }
    ],
    temperature: 0.3,
    max_tokens: 2000,
    stream: true
  };
}

function buildCaptureAreaBody({ imageUrl, prompt, targetLang }) {
  const userPrompt = prompt?.trim();
  const instruction = userPrompt || 'Extract the visible text from this screenshot.';

  return {
    model: 'qwen/qwen3.5-9b',
    messages: [
      {
        role: 'system',
        content: userPrompt
          ? `You analyze the selected screenshot and answer the user's request in ${targetLang}.
Base the answer only on visible screenshot content.
If a fragment is unreadable, mark it as [unclear].
If the request cannot be answered from the screenshot, say so briefly.`
          : `Extract all readable text from this screenshot.
Preserve line breaks, columns, labels, bullet points and simple structure.
Do not translate or explain.
If a fragment is unreadable, mark it as [unclear].
If there is no readable text, say so briefly.`
      },
      {
        role: 'user',
        content: [
          { type: 'text', text: `/no_think\n${instruction}` },
          { type: 'image_url', image_url: { url: imageUrl } }
        ]
      }
    ],
    temperature: 0.3,
    max_tokens: 2000,
    stream: true
  };
}

function buildChatBody({ targetLang, question, context = {}, images = [], files = [] }) {
  const history = (context.history || [])
    .map((message) => `${message.role === 'user' ? 'User' : 'Assistant'}: ${message.content}`)
    .join('\n\n');
  const originalBlock = context.originalText
    ? `${context.sourceType === 'capture' ? 'Captured text' : 'Original selected text'}:\n${context.originalText}\n\n`
    : '';
  const pageBlock = context.pageTitle || context.pageUrl
    ? `Current page: ${[context.pageTitle, context.pageUrl].filter(Boolean).join(' — ')}\n\n`
    : '';
  const previousBlock = context.lastAnswer
    ? `Initial action: ${context.action}\nPrevious assistant answer:\n${context.lastAnswer}\n\n`
    : '';
  const historyBlock = history ? `Conversation so far:\n${history}\n\n` : '';
  const filesBlock = files.length
    ? files.map((file) => `Attached file "${file.name}":\n\`\`\`\n${file.text}\n\`\`\`\n\n`).join('')
    : '';
  const imagesNote = images.length
    ? `${images.length} image(s) from this session are attached below, most recent last.\n\n`
    : '';
  const text = `/no_think
${pageBlock}${originalBlock}${previousBlock}${historyBlock}${filesBlock}${imagesNote}User question:
${question}`;

  return {
    model: 'qwen/qwen3.5-9b',
    messages: [
      {
        role: 'system',
        content: `Ты ассистент-переводчик в браузере. Отвечай на ${targetLang}, если пользователь не просит другой язык.
Учитывай исходный контент, предыдущие ответы, приложенные изображения и файлы.
Если приложены изображения, опирайся на то, что на них действительно видно; нечитаемое помечай как [unclear].
Не добавляй факты, которых нет в контексте, если пользователь прямо не просит творчески переформулировать.
Используй Markdown, когда он помогает: списки, заголовки, таблицы, блоки кода.`
      },
      {
        role: 'user',
        content: images.length
          ? [{ type: 'text', text }, ...images.map((url) => ({ type: 'image_url', image_url: { url } }))]
          : text
      }
    ],
    temperature: 0.3,
    max_tokens: 2000,
    stream: true
  };
}

function buildImageTranslationBody({ targetLang, imageUrl }) {
  return {
    model: 'qwen/qwen3.5-9b',
    messages: [
      {
        role: 'system',
        content: `You translate visible text from images to ${targetLang}. Return only the translation, no explanations, no quotes.`
      },
      {
        role: 'user',
        content: [
          { type: 'text', text: '/no_think\nTranslate the visible text in this image.' },
          { type: 'image_url', image_url: { url: imageUrl } }
        ]
      }
    ],
    temperature: 0.3,
    max_tokens: 2000,
    stream: true
  };
}

async function postImageChatCompletion({ lmPort, targetLang, imageUrl }) {
  const payloads = await imageUrlToPayloads(imageUrl);
  let lastError = null;

  for (const payload of payloads) {
    try {
      return await postChatCompletion({
        lmPort,
        body: buildImageTranslationBody({ targetLang, imageUrl: payload })
      });
    } catch (err) {
      lastError = err;
      if (!/HTTP 400|Invalid url|base64 encoded image/i.test(err.message)) {
        throw err;
      }
    }
  }

  throw lastError;
}

async function postImageCaptureCompletion({ lmPort, imageUrl, prompt, targetLang }) {
  const payloads = await imageUrlToPayloads(imageUrl);
  let lastError = null;

  for (const payload of payloads) {
    try {
      return await postChatCompletion({
        lmPort,
        body: buildCaptureAreaBody({ imageUrl: payload, prompt, targetLang })
      });
    } catch (err) {
      lastError = err;
      if (!/HTTP 400|Invalid url|base64 encoded image/i.test(err.message)) {
        throw err;
      }
    }
  }

  throw lastError;
}

function safePostMessage(port, message) {
  try {
    port.postMessage(message);
    return true;
  } catch (err) {
    console.warn('[Translator] unable to post message:', err.message);
    return false;
  }
}

async function streamCompletion({ port, response }) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let chunkCount = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop();

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('data: ')) continue;
      const data = trimmed.slice(6);
      if (data === '[DONE]') {
        safePostMessage(port, { action: 'done' });
        return;
      }
      try {
        const parsed = JSON.parse(data);
        if (parsed.type === 'error') {
          throw new Error(parsed.error?.message || 'Anthropic stream error');
        }
        if (parsed.type === 'message_stop') {
          safePostMessage(port, { action: 'done' });
          return;
        }
        // OpenAI-style (LM Studio): choices[0].delta.content; reasoning_content = thinking, ignore it
        // Anthropic: content_block_delta with text_delta; thinking deltas are ignored
        const chunk = parsed.choices?.[0]?.delta?.content
          ?? (parsed.delta?.type === 'text_delta' ? parsed.delta.text : undefined);
        if (chunk) {
          chunkCount++;
          if (!safePostMessage(port, { action: 'chunk', text: chunk })) return;
        }
      } catch (e) {
        if (!(e instanceof SyntaxError)) throw e;
        /* skip malformed SSE line */
      }
    }
  }

  safePostMessage(port, { action: 'done' });
}

// Long-lived port connection for streaming translation back to content script
chrome.runtime.onConnect.addListener((port) => {
  console.log('[Translator BG] onConnect:', port.name);
  if (port.name !== 'translator') return;

  port.onMessage.addListener(async (request) => {
    if (
      request.action !== 'translate'
      && request.action !== 'explain'
      && request.action !== 'summarize'
      && request.action !== 'captureArea'
      && request.action !== 'chat'
      && request.action !== 'translateImage'
    ) return;

    const { text, imageUrl, prompt, question, context, images, files, lmPort, targetLang, rect, devicePixelRatio } = request;

    try {
      let res;

      if (request.action === 'translateImage') {
        res = await postImageChatCompletion({ lmPort, targetLang, imageUrl });
      } else if (request.action === 'explain') {
        res = await postChatCompletion({
          lmPort,
          body: buildExplainBody({ targetLang, text })
        });
      } else if (request.action === 'summarize') {
        res = await postChatCompletion({
          lmPort,
          body: buildSummarizeBody({ targetLang, text })
        });
      } else if (request.action === 'captureArea') {
        const croppedImageUrl = imageUrl || await captureVisibleAreaImage({ port, rect, devicePixelRatio });
        res = await postImageCaptureCompletion({ lmPort, imageUrl: croppedImageUrl, prompt, targetLang });
      } else if (request.action === 'chat') {
        res = await postChatCompletion({
          lmPort,
          body: buildChatBody({ targetLang, question, context, images, files })
        });
      } else {
        res = await postChatCompletion({
          lmPort,
          body: buildTranslationBody({ targetLang, text })
        });
      }

      await streamCompletion({ port, response: res });
    } catch (err) {
      console.error('[Translator] error:', err.message);
      safePostMessage(port, { action: 'error', error: normalizeErrorMessage(err) });
    }
  });
});
