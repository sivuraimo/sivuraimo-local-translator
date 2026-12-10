let translateBtn = null;
let translatePopup = null;
let popupResultEl = null;   // direct reference, not searched by id
let popupLangEl = null;
let popupLabelEl = null;
let exportBtnEl = null;
let exportMenuEl = null;
let mainCopyBtnEl = null;
let stopBtnEl = null;
let chatEl = null;
let chatMessagesEl = null;
let chatInputEl = null;
let chatSendEl = null;
let popupBodyEl = null;
let attachmentsEl = null;
let fileInputEl = null;
let composerNoticeEl = null;
let dropOverlayEl = null;
let composerAttachments = [];
let composerNoticeTimer = 0;
let nextAttachmentId = 1;
let popupMode = 'float';
let floatGeometry = null;
const rawTextByEl = new WeakMap();
let captureOverlayEl = null;
let captureSelectionEl = null;
let captureToolbarEl = null;
let captureSendEl = null;
let captureCancelEl = null;
let currentSelection = '';
let isStreaming = false;
let isDraggingPopup = false;
let lastContextMenuPoint = null;
let activeStreamId = 0;
let activePort = null;
let activeTargetEl = null;
let sessionContext = null;
let chatHistory = [];
let lastCopyText = '';
const POPUP_MIN_WIDTH = 300;
const POPUP_MIN_HEIGHT = 190;
const POPUP_DEFAULT_WIDTH = 320;
const POPUP_MARGIN = 10;
const POPUP_MODES = ['float', 'dock', 'half'];
const POPUP_MODE_STORAGE_KEY = 'ltPopupMode';
const POPUP_DOCK_WIDTH = 440;
const POPUP_DOCK_HEIGHT = 620;
const POPUP_DOCK_GAP = 16;
const CHAT_INPUT_MIN_HEIGHT = 22;
const CHAT_INPUT_MAX_HEIGHT = 120;
const CHAT_INPUT_DEFAULT_PLACEHOLDER = 'Ask a follow-up...';
const CHAT_INPUT_EMPTY_PLACEHOLDER = 'Ask anything...';
const MAX_ATTACHMENTS = 6;
const MAX_SESSION_IMAGES = 4;
const MAX_TEXT_FILE_BYTES = 200 * 1024;
const MAX_IMAGE_SIDE = 1600;
const TEXT_FILE_PATTERN = /\.(txt|md|markdown|csv|tsv|json|xml|html?|css|scss|js|mjs|cjs|ts|tsx|jsx|py|java|kt|swift|go|rs|rb|php|c|h|cpp|hpp|cs|sh|zsh|sql|ya?ml|toml|ini|log|srt|vtt)$/i;

function createButton() {
  const btn = document.createElement('div');
  btn.id = 'lt-translate-btn';
  btn.innerHTML = `
    <button type="button" class="lt-action-btn" data-action="translate">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M5 8l6 6"/><path d="M4 14l6-6 2-2"/><path d="M2 5h12"/><path d="M7 2h1"/><path d="M22 22l-5-10-5 10"/><path d="M14 18h6"/></svg>
      Translate
    </button>
    <button type="button" class="lt-action-btn" data-action="explain">
      Explain
    </button>
    <button type="button" class="lt-action-btn" data-action="summarize">
      Summarize
    </button>
  `;
  btn.addEventListener('click', (e) => {
    const actionBtn = e.target.closest?.('.lt-action-btn');
    if (!actionBtn) return;

    handleTextAction(actionBtn.dataset.action);
  });
  shieldFromPageModals(btn);
  document.body.appendChild(btn);
  return btn;
}

function createPopup() {
  const popup = document.createElement('div');
  popup.id = 'lt-popup';
  popup.innerHTML = `
    <div class="lt-header">
      <div class="lt-title">
        <span class="lt-label">Translate</span>
        <span class="lt-lang"></span>
      </div>
      <div class="lt-header-actions">
        <button class="lt-mode-btn" type="button" data-popup-mode="dock" aria-pressed="false" aria-label="Pin to bottom-right corner" title="Pin to corner">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><rect x="12.5" y="12.5" width="5" height="5" rx="1" fill="currentColor" stroke="none"/></svg>
        </button>
        <button class="lt-mode-btn" type="button" data-popup-mode="half" aria-pressed="false" aria-label="Open as side panel" title="Side panel">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M12 3v18"/><path d="M12 3h7a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-7z" fill="currentColor" stroke="none" opacity="0.45"/></svg>
        </button>
        <div class="lt-export-wrap">
          <button class="lt-export" type="button" aria-label="Export result" title="Export">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12"/><path d="m7 8 5-5 5 5"/><path d="M5 15v4a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-4"/></svg>
          </button>
          <div class="lt-export-menu" hidden>
            <button type="button" data-export-action="copy">Copy</button>
            <button type="button" data-export-action="save">Save .md</button>
          </div>
        </div>
        <button class="lt-close" type="button" aria-label="Close session" title="Close session"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg></button>
      </div>
    </div>
    <div class="lt-body">
      <div class="lt-empty-hint">
        <div class="lt-empty-title">What can I help with?</div>
        <div class="lt-starters">
          <button class="lt-starter" type="button" data-starter="capture">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8V6a2 2 0 0 1 2-2h2"/><path d="M16 4h2a2 2 0 0 1 2 2v2"/><path d="M20 16v2a2 2 0 0 1-2 2h-2"/><path d="M8 20H6a2 2 0 0 1-2-2v-2"/><circle cx="12" cy="12" r="3"/></svg>
            Capture an area of the page
          </button>
          <button class="lt-starter" type="button" data-starter="attach">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m21.4 11.1-9.2 9.2a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 0 1-2.8-2.8l8.5-8.5"/></svg>
            Attach an image or file
          </button>
          <button class="lt-starter" type="button" data-starter="paste">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/></svg>
            Paste a screenshot with ⌘V
          </button>
        </div>
      </div>
      <div class="lt-result-wrap">
        <div class="lt-result"></div>
        <div class="lt-message-actions">
          <button class="lt-answer-copy lt-main-copy" type="button" aria-label="Copy answer" title="Copy answer" hidden>
            <svg class="lt-copy-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>
            <svg class="lt-copy-check" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m20 6-11 11-5-5"/></svg>
          </button>
        </div>
      </div>
      <div class="lt-chat-messages"></div>
    </div>
    <div class="lt-chat" hidden>
      <form class="lt-chat-form">
        <div class="lt-chat-composer">
          <div class="lt-attachments" hidden></div>
          <textarea class="lt-chat-input" rows="1" placeholder="Ask a follow-up..." autocomplete="off"></textarea>
          <div class="lt-composer-bar">
            <div class="lt-composer-tools">
              <button class="lt-tool-btn lt-attach-btn" type="button" aria-label="Attach image or file" title="Attach image or file">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14"/><path d="M5 12h14"/></svg>
              </button>
              <button class="lt-tool-btn lt-shot-btn" type="button" aria-label="Capture an area of the page" title="Capture an area of the page">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8V6a2 2 0 0 1 2-2h2"/><path d="M16 4h2a2 2 0 0 1 2 2v2"/><path d="M20 16v2a2 2 0 0 1-2 2h-2"/><path d="M8 20H6a2 2 0 0 1-2-2v-2"/><circle cx="12" cy="12" r="3"/></svg>
              </button>
            </div>
            <div class="lt-composer-notice" hidden></div>
            <button class="lt-chat-send" type="submit" aria-label="Send message" title="Send">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5"/><path d="m5 12 7-7 7 7"/></svg>
            </button>
            <button class="lt-stop" type="button" aria-label="Stop generation" title="Stop" hidden>
              <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor"><rect x="5" y="5" width="14" height="14" rx="2"/></svg>
            </button>
          </div>
        </div>
        <input class="lt-file-input" type="file" multiple hidden accept="image/*,.txt,.md,.markdown,.csv,.tsv,.json,.xml,.html,.css,.js,.ts,.tsx,.jsx,.py,.java,.go,.rs,.rb,.php,.c,.cpp,.cs,.sh,.sql,.yaml,.yml,.toml,.log,.srt,.vtt">
      </form>
    </div>
    <div class="lt-drop-overlay" hidden>
      <div class="lt-drop-card">Drop images or text files</div>
    </div>
    <div class="lt-resize-handle lt-resize-n" data-resize-edge="n"></div>
    <div class="lt-resize-handle lt-resize-e" data-resize-edge="e"></div>
    <div class="lt-resize-handle lt-resize-s" data-resize-edge="s"></div>
    <div class="lt-resize-handle lt-resize-w" data-resize-edge="w"></div>
    <div class="lt-resize-handle lt-resize-ne" data-resize-edge="ne"></div>
    <div class="lt-resize-handle lt-resize-se" data-resize-edge="se"></div>
    <div class="lt-resize-handle lt-resize-sw" data-resize-edge="sw"></div>
    <div class="lt-resize-handle lt-resize-nw" data-resize-edge="nw"></div>
  `;
  shieldFromPageModals(popup);
  document.body.appendChild(popup);
  // store direct references — no getElementById on document
  popupLabelEl = popup.querySelector('.lt-label');
  popupLangEl = popup.querySelector('.lt-lang');
  popupResultEl = popup.querySelector('.lt-result');
  exportBtnEl = popup.querySelector('.lt-export');
  exportMenuEl = popup.querySelector('.lt-export-menu');
  mainCopyBtnEl = popup.querySelector('.lt-main-copy');
  stopBtnEl = popup.querySelector('.lt-stop');
  chatEl = popup.querySelector('.lt-chat');
  chatMessagesEl = popup.querySelector('.lt-chat-messages');
  chatInputEl = popup.querySelector('.lt-chat-input');
  chatSendEl = popup.querySelector('.lt-chat-send');
  popupBodyEl = popup.querySelector('.lt-body');
  attachmentsEl = popup.querySelector('.lt-attachments');
  fileInputEl = popup.querySelector('.lt-file-input');
  composerNoticeEl = popup.querySelector('.lt-composer-notice');
  dropOverlayEl = popup.querySelector('.lt-drop-overlay');
  setupComposerAttachments(popup);
  popup.querySelectorAll('.lt-mode-btn').forEach((button) => {
    button.addEventListener('click', () => {
      const mode = button.dataset.popupMode;
      setPopupMode(popupMode === mode ? 'float' : mode);
    });
  });
  stopBtnEl.addEventListener('click', stopGeneration);
  chatInputEl.addEventListener('input', resizeChatInput);
  chatInputEl.addEventListener('keydown', handleChatInputKeydown);
  exportBtnEl.addEventListener('click', toggleExportMenu);
  exportMenuEl.addEventListener('click', handleExportMenuClick);
  mainCopyBtnEl.addEventListener('click', () => copyAnswer(mainCopyBtnEl, getRawText(popupResultEl)));
  popup.querySelector('.lt-close').addEventListener('click', hideAll);
  popup.querySelector('.lt-chat-form').addEventListener('submit', handleChatSubmit);

  // Draggable via header
  const header = popup.querySelector('.lt-header');
  let dragging = false, dragOffsetX = 0, dragOffsetY = 0;
  let resizing = false, resizeEdge = '', resizeStart = null;

  header.addEventListener('mousedown', (e) => {
    if (e.target.closest('.lt-header-actions')) return;
    if (popupMode !== 'float') return;
    dragging = true;
    isDraggingPopup = true;
    const rect = popup.getBoundingClientRect();
    dragOffsetX = e.clientX - rect.left;
    dragOffsetY = e.clientY - rect.top;
    header.classList.add('lt-dragging');
    e.preventDefault();
  });

  document.addEventListener('mousemove', (e) => {
    if (!dragging) return;
    const width = popup.offsetWidth || POPUP_DEFAULT_WIDTH;
    const height = popup.offsetHeight || POPUP_MIN_HEIGHT;
    const nextLeft = clamp(e.clientX - dragOffsetX, 0, window.innerWidth - width);
    const nextTop = clamp(e.clientY - dragOffsetY, 0, window.innerHeight - height);
    popup.style.left = nextLeft + 'px';
    popup.style.top = nextTop + 'px';
  });

  popup.querySelectorAll('.lt-resize-handle').forEach((handle) => {
    handle.addEventListener('mousedown', (e) => {
      resizing = true;
      isDraggingPopup = true;
      resizeEdge = handle.dataset.resizeEdge;
      const rect = popup.getBoundingClientRect();
      resizeStart = {
        x: e.clientX,
        y: e.clientY,
        left: rect.left,
        top: rect.top,
        width: rect.width,
        height: rect.height
      };
      popup.classList.add('lt-resizing');
      e.preventDefault();
      e.stopPropagation();
    });
  });

  document.addEventListener('mousemove', (e) => {
    if (!resizing || !resizeStart) return;
    resizePopup(e, popup, resizeEdge, resizeStart);
  });

  document.addEventListener('mouseup', () => {
    if (dragging) {
      dragging = false;
      isDraggingPopup = false;
      header.classList.remove('lt-dragging');
    }
    if (resizing) {
      resizing = false;
      isDraggingPopup = false;
      resizeEdge = '';
      resizeStart = null;
      popup.classList.remove('lt-resizing');
    }
  });

  // An auto-height floating window grows while the answer streams: keep it on screen.
  let lastPopupWidth = 0;
  new ResizeObserver(() => {
    if (popup.style.display === 'none') return;
    // The input's height depends on its width (wrapped text and placeholder).
    if (popup.offsetWidth !== lastPopupWidth) {
      lastPopupWidth = popup.offsetWidth;
      resizeChatInput();
    }
    if (popupMode !== 'float') return;
    const rect = popup.getBoundingClientRect();
    if (rect.bottom > window.innerHeight - POPUP_MARGIN) {
      popup.style.top = Math.max(POPUP_MARGIN, window.innerHeight - POPUP_MARGIN - rect.height) + 'px';
    }
  }).observe(popup);

  translatePopup = popup;
  if (popupMode === 'float') applyPopupMode(popup);
  else setPopupMode(popupMode, { persist: false });
  chrome.storage?.local?.get({ [POPUP_MODE_STORAGE_KEY]: 'float' }, (stored) => {
    if (chrome.runtime.lastError) return;
    const mode = stored?.[POPUP_MODE_STORAGE_KEY];
    if (POPUP_MODES.includes(mode) && mode !== popupMode) setPopupMode(mode, { persist: false });
  });

  return popup;
}

// Window modes: 'float' sits where it was opened and can be dragged; 'dock' is pinned to the
// bottom-right corner; 'half' is a full-height side panel on the right half of the viewport.
function setPopupMode(mode, { persist = true } = {}) {
  if (!POPUP_MODES.includes(mode)) return;
  const popup = translatePopup;

  if (popup && popupMode === 'float' && mode !== 'float') {
    floatGeometry = {
      left: popup.style.left,
      top: popup.style.top,
      width: popup.style.width,
      height: popup.style.height
    };
  }

  popupMode = mode;

  if (popup) {
    const s = popup.style;
    if (mode === 'dock') {
      s.width = POPUP_DOCK_WIDTH + 'px';
      s.height = Math.min(POPUP_DOCK_HEIGHT, window.innerHeight - POPUP_DOCK_GAP * 2) + 'px';
    } else if (mode === 'half') {
      s.width = Math.round(window.innerWidth / 2) + 'px';
      s.height = '';
    } else {
      const geometry = floatGeometry || {};
      s.width = geometry.width || POPUP_DEFAULT_WIDTH + 'px';
      s.height = geometry.height || '';
      const width = parseFloat(s.width) || POPUP_DEFAULT_WIDTH;
      const left = parseFloat(geometry.left);
      const top = parseFloat(geometry.top);
      s.left = clamp(Number.isFinite(left) ? left : window.innerWidth - width - 24, POPUP_MARGIN, Math.max(POPUP_MARGIN, window.innerWidth - width - POPUP_MARGIN)) + 'px';
      s.top = clamp(Number.isFinite(top) ? top : 80, POPUP_MARGIN, Math.max(POPUP_MARGIN, window.innerHeight - POPUP_MIN_HEIGHT - POPUP_MARGIN)) + 'px';
    }
    applyPopupMode(popup);
  }

  if (persist) {
    chrome.storage?.local?.set({ [POPUP_MODE_STORAGE_KEY]: mode }, () => void chrome.runtime.lastError);
  }
}

function applyPopupMode(popup) {
  popup.dataset.mode = popupMode;
  popup.querySelectorAll('.lt-mode-btn').forEach((button) => {
    const active = button.dataset.popupMode === popupMode;
    button.classList.toggle('lt-active', active);
    button.setAttribute('aria-pressed', String(active));
    if (button.dataset.popupMode === 'dock') button.title = active ? 'Unpin window' : 'Pin to corner';
    if (button.dataset.popupMode === 'half') button.title = active ? 'Back to floating window' : 'Side panel';
  });
  updatePopupScrollAreas(popup);
}

function showLoading(targetEl = popupResultEl) {
  if (targetEl) {
    rawTextByEl.delete(targetEl);
    targetEl.innerHTML = '<div class="lt-loading"><span class="lt-thinking">Thinking</span></div>';
  }
}

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function resizeChatInput() {
  if (!chatInputEl) return;
  chatInputEl.style.height = 'auto';
  const nextHeight = Math.max(
    CHAT_INPUT_MIN_HEIGHT,
    Math.min(chatInputEl.scrollHeight, CHAT_INPUT_MAX_HEIGHT)
  );
  chatInputEl.style.height = nextHeight + 'px';
  chatInputEl.style.overflowY = chatInputEl.scrollHeight > CHAT_INPUT_MAX_HEIGHT ? 'auto' : 'hidden';
  updatePopupScrollAreas();
}

function handleChatInputKeydown(e) {
  if (e.key !== 'Enter' || e.shiftKey || e.metaKey || e.ctrlKey || e.altKey) return;
  e.preventDefault();
  if (chatInputEl?.form) {
    chatInputEl.form.requestSubmit();
  }
}

// Sites with modal dialogs (Radix UI on Mobbin, etc.) set `pointer-events: none` on <body>
// and close/refocus the dialog on any pointerdown or focusin outside it. Our UI lives in
// <body>, so keep those events from reaching the page's document-level listeners.
function shieldFromPageModals(el) {
  for (const type of ['pointerdown', 'focusin']) {
    el.addEventListener(type, (e) => e.stopPropagation());
  }
  // Page-level hotkeys (Mobbin: arrows, letters) would otherwise swallow typing in our inputs.
  for (const type of ['keydown', 'keypress', 'keyup']) {
    el.addEventListener(type, (e) => e.stopPropagation());
  }
}

// Model answers are Markdown: render it sanitized, but keep the raw text for copy and export.
function renderMarkdown(el, text) {
  rawTextByEl.set(el, text);
  const { marked, DOMPurify } = globalThis;
  if (!marked?.parse || !DOMPurify?.sanitize) {
    el.textContent = text;
    return;
  }

  el.classList.add('lt-md');
  el.innerHTML = DOMPurify.sanitize(marked.parse(text, { gfm: true, breaks: true }));
  el.querySelectorAll('a[href]').forEach((link) => {
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
  });
}

function getRawText(el) {
  return rawTextByEl.get(el) ?? el?.textContent ?? '';
}

function isBodyScrolledToBottom() {
  if (!popupBodyEl) return true;
  return popupBodyEl.scrollHeight - popupBodyEl.scrollTop - popupBodyEl.clientHeight < 40;
}

function scrollBodyToBottom() {
  if (popupBodyEl) popupBodyEl.scrollTop = popupBodyEl.scrollHeight;
}

function isOwnUi(node) {
  return node instanceof Element
    && !!node.closest('#lt-popup, #lt-translate-btn, #lt-capture-overlay');
}

// A focus trap (Radix FocusScope) listens for `focusout` on its dialog and pulls focus back
// when it moves outside. That event fires on the page's element, so the per-element shield
// above cannot catch it: intercept it at window capture phase when focus is moving into our UI.
window.addEventListener('focusout', (e) => {
  if (isOwnUi(e.relatedTarget)) e.stopImmediatePropagation();
}, true);

function waitForRepaint() {
  return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
}

function removeCaptureOverlay() {
  if (!captureOverlayEl) return;

  captureOverlayEl.remove();
  captureOverlayEl = null;
  captureSelectionEl = null;
  captureToolbarEl = null;
  captureSendEl = null;
  captureCancelEl = null;
  document.documentElement.style.cursor = '';
  document.body.style.userSelect = '';
}

function captureAreaImage(rect, devicePixelRatio) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage({
      action: 'captureAreaImage',
      rect,
      devicePixelRatio
    }, (response) => {
      const err = chrome.runtime.lastError;
      if (err) {
        reject(new Error(err.message));
        return;
      }
      if (response?.error) {
        reject(new Error(response.error));
        return;
      }
      if (!response?.imageUrl) {
        reject(new Error('Unable to capture selected area.'));
        return;
      }

      resolve(response.imageUrl);
    });
  });
}

function clampRectToViewport(rect) {
  const left = Math.max(0, rect.left);
  const top = Math.max(0, rect.top);
  const right = Math.min(window.innerWidth, rect.right);
  const bottom = Math.min(window.innerHeight, rect.bottom);
  return {
    left,
    top,
    width: Math.max(0, right - left),
    height: Math.max(0, bottom - top)
  };
}

function positionCaptureToolbar(rect) {
  if (!captureToolbarEl) return;
  const toolbarWidth = captureToolbarEl.offsetWidth || 312;
  const toolbarHeight = captureToolbarEl.offsetHeight || 38;
  const margin = 10;
  const left = clamp(
    rect.left + rect.width / 2 - toolbarWidth / 2,
    margin,
    Math.max(margin, window.innerWidth - toolbarWidth - margin)
  );
  const belowTop = rect.top + rect.height + 12;
  const aboveTop = rect.top - toolbarHeight - 12;
  const hasRoomBelow = belowTop + toolbarHeight <= window.innerHeight - margin;
  const top = hasRoomBelow ? belowTop : Math.max(margin, aboveTop);
  captureToolbarEl.style.left = `${left}px`;
  captureToolbarEl.style.top = `${top}px`;
}

function setCaptureSelectionRect(rect) {
  if (!captureSelectionEl) return;
  captureSelectionEl.style.left = `${rect.left}px`;
  captureSelectionEl.style.top = `${rect.top}px`;
  captureSelectionEl.style.width = `${rect.width}px`;
  captureSelectionEl.style.height = `${rect.height}px`;
}

function getCaptureActionRequest(action, targetLang) {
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

// Grab a viewport rect as a PNG data URL, hiding our own window so it is not in the shot.
async function captureRect(rect) {
  const devicePixelRatio = window.devicePixelRatio || 1;
  if (translatePopup) translatePopup.style.visibility = 'hidden';
  try {
    await waitForRepaint();
    return await captureAreaImage(rect, devicePixelRatio);
  } finally {
    if (translatePopup) translatePopup.style.visibility = '';
  }
}

// options.onCapture: skip the action toolbar and hand the captured image to the caller
// (the composer's screenshot button attaches it to the next message).
function startAreaCapture(options = {}) {
  if (captureOverlayEl) return;

  const overlay = document.createElement('div');
  overlay.id = 'lt-capture-overlay';
  overlay.innerHTML = `
    <div class="lt-capture-selection" hidden></div>
    <div class="lt-capture-toolbar" hidden>
      <button type="button" class="lt-action-btn" data-capture-action="translate">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M5 8l6 6"/><path d="M4 14l6-6 2-2"/><path d="M2 5h12"/><path d="M7 2h1"/><path d="M22 22l-5-10-5 10"/><path d="M14 18h6"/></svg>
        Translate
      </button>
      <button type="button" class="lt-action-btn" data-capture-action="explain" title="What's on this screenshot?">Explain</button>
      <button type="button" class="lt-action-btn" data-capture-action="extract">Extract text</button>
      <button type="button" class="lt-action-btn" data-capture-action="custom">Custom prompt</button>
      <button type="button" class="lt-action-btn lt-capture-cancel">Cancel</button>
    </div>
  `;
  shieldFromPageModals(overlay);
  document.body.appendChild(overlay);

  captureOverlayEl = overlay;
  captureSelectionEl = overlay.querySelector('.lt-capture-selection');
  captureToolbarEl = overlay.querySelector('.lt-capture-toolbar');
  captureSendEl = overlay.querySelector('.lt-capture-send');
  captureCancelEl = overlay.querySelector('.lt-capture-cancel');
  document.documentElement.style.cursor = 'crosshair';
  document.body.style.userSelect = 'none';

  const state = {
    dragging: false,
    startX: 0,
    startY: 0,
    rect: null
  };

  const cleanup = () => {
    overlay.removeEventListener('mousedown', onMouseDown);
    document.removeEventListener('mousemove', onMouseMove);
    document.removeEventListener('mouseup', onMouseUp);
    document.removeEventListener('keydown', onKeyDown, true);
    captureToolbarEl?.removeEventListener('mousedown', onToolbarMouseDown);
    captureToolbarEl?.removeEventListener('click', onToolbarClick);
    captureCancelEl?.removeEventListener('click', onCancel);
    removeCaptureOverlay();
  };

  const onCancel = () => {
    cleanup();
  };

  const onKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      cleanup();
    }
  };

  const onMouseDown = (e) => {
    if (e.button !== 0) return;
    if (e.target.closest('.lt-capture-toolbar')) return;

    state.dragging = true;
    state.startX = e.clientX;
    state.startY = e.clientY;
    state.rect = null;
    captureSelectionEl.hidden = false;
    captureToolbarEl.hidden = true;
    setCaptureSelectionRect({ left: e.clientX, top: e.clientY, width: 0, height: 0 });
    e.preventDefault();
  };

  const onMouseMove = (e) => {
    if (!state.dragging) return;

    const rect = clampRectToViewport({
      left: Math.min(state.startX, e.clientX),
      top: Math.min(state.startY, e.clientY),
      right: Math.max(state.startX, e.clientX),
      bottom: Math.max(state.startY, e.clientY)
    });

    state.rect = rect;
    setCaptureSelectionRect(rect);
  };

  const onMouseUp = () => {
    if (!state.dragging) return;
    state.dragging = false;

    if (!state.rect || state.rect.width < 8 || state.rect.height < 8) {
      cleanup();
      return;
    }

    if (options.onCapture) {
      const rect = { ...state.rect };
      cleanup();
      captureRect(rect)
        .then(options.onCapture)
        .catch((err) => options.onError?.(err));
      return;
    }

    captureToolbarEl.hidden = false;
    positionCaptureToolbar(state.rect);
  };

  const runQuickCaptureAction = async (action) => {
    if (!state.rect) return;
    const rect = { ...state.rect };

    try {
      const settings = await getSettings();
      cleanup();
      const imageUrl = await captureRect(rect);
      resetSession();

      if (action === 'custom') {
        openChat({ x: rect.left, y: rect.top, settings, attachments: [makeImageAttachment(imageUrl, 'Screenshot')] });
        return;
      }

      const targetLang = settings.targetLang;
      const { label, prompt } = getCaptureActionRequest(action, targetLang);

      showPopup(rect.left, rect.top, targetLang, label);
      clearChat();
      sessionContext = {
        sourceType: 'capture',
        action: 'captureArea',
        originalText: '',
        targetLang,
        lastAnswer: '',
        images: [imageUrl]
      };

      streamTranslation({
        action: 'captureArea',
        imageUrl,
        prompt,
        lmPort: settings.port,
        targetLang
      }, {
        onComplete(answer) {
          if (!sessionContext) return;
          sessionContext.originalText = answer;
          sessionContext.lastAnswer = answer;
          lastCopyText = answer;
          setChatVisible(true);
          chatInputEl?.focus();
        }
      });
    } catch (err) {
      cleanup();
      showPopup(rect.left, rect.top, 'unknown', 'Capture');
      showError(err.message || 'Unable to read extension settings');
    }
  };

  const onToolbarMouseDown = (e) => {
    // Keep focus where it is so a page's focus trap does not react to the toolbar.
    e.preventDefault();
  };

  const onToolbarClick = (e) => {
    const actionButton = e.target.closest?.('button[data-capture-action]');
    if (!actionButton) return;
    runQuickCaptureAction(actionButton.dataset.captureAction);
  };

  overlay.addEventListener('mousedown', onMouseDown);
  document.addEventListener('mousemove', onMouseMove);
  document.addEventListener('mouseup', onMouseUp);
  document.addEventListener('keydown', onKeyDown, true);
  captureToolbarEl.addEventListener('mousedown', onToolbarMouseDown);
  captureToolbarEl.addEventListener('click', onToolbarClick);
  captureCancelEl.addEventListener('click', onCancel);
}

function resizePopup(e, popup, edge, start) {
  const maxWidth = Math.max(POPUP_MIN_WIDTH, window.innerWidth);
  const maxHeight = Math.max(POPUP_MIN_HEIGHT, window.innerHeight);
  let nextLeft = start.left;
  let nextTop = start.top;
  let nextWidth = start.width;
  let nextHeight = start.height;
  const dx = e.clientX - start.x;
  const dy = e.clientY - start.y;

  if (edge.includes('e')) {
    nextWidth = clamp(start.width + dx, POPUP_MIN_WIDTH, maxWidth - start.left);
  }

  if (edge.includes('s')) {
    nextHeight = clamp(start.height + dy, POPUP_MIN_HEIGHT, maxHeight - start.top);
  }

  if (edge.includes('w')) {
    const maxRightWidth = start.left + start.width;
    nextWidth = clamp(start.width - dx, POPUP_MIN_WIDTH, maxRightWidth);
    nextLeft = start.left + start.width - nextWidth;
  }

  if (edge.includes('n')) {
    const maxBottomHeight = start.top + start.height;
    nextHeight = clamp(start.height - dy, POPUP_MIN_HEIGHT, maxBottomHeight);
    nextTop = start.top + start.height - nextHeight;
  }

  popup.style.left = Math.max(0, nextLeft) + 'px';
  popup.style.top = Math.max(0, nextTop) + 'px';
  popup.style.width = nextWidth + 'px';
  popup.style.height = nextHeight + 'px';
  updatePopupScrollAreas(popup);
}

// The answer and the follow-up chat share one scroll area (.lt-body) above a fixed composer,
// so layout is pure CSS; this only flags a floating window that still sizes to its content.
function updatePopupScrollAreas(popup = translatePopup) {
  if (!popup) return;
  popup.classList.toggle('lt-auto-height', popupMode === 'float' && !popup.style.height);
}

function showError(message, targetEl = popupResultEl) {
  if (!targetEl) return;

  rawTextByEl.delete(targetEl);
  targetEl.textContent = '';
  const errorEl = document.createElement('span');
  errorEl.className = 'lt-error';
  errorEl.textContent = message;
  targetEl.appendChild(errorEl);
}

function showButton(x, y) {
  if (!translateBtn) translateBtn = createButton();
  translateBtn.style.left = x + 'px';
  translateBtn.style.top = Math.max(10, y - 44) + 'px';
  translateBtn.style.display = 'flex';
}

function showPopup(x, y, targetLang, label = 'Translate') {
  if (!translatePopup) translatePopup = createPopup();

  const popupWidth = parseFloat(floatGeometry?.width || translatePopup.style.width) || POPUP_DEFAULT_WIDTH;
  const maxLeft = Math.max(POPUP_MARGIN, window.innerWidth - popupWidth - POPUP_MARGIN);
  const left = clamp(x, POPUP_MARGIN, maxLeft) + 'px';
  const top = clamp(y, POPUP_MARGIN, Math.max(POPUP_MARGIN, window.innerHeight - POPUP_MIN_HEIGHT - POPUP_MARGIN)) + 'px';

  if (popupMode === 'float') {
    translatePopup.style.left = left;
    translatePopup.style.top = top;
    if (!translatePopup.style.width) translatePopup.style.width = POPUP_DEFAULT_WIDTH + 'px';
  } else {
    // Pinned modes ignore the anchor point; remember it for when the user unpins.
    floatGeometry = { ...floatGeometry, left, top };
  }
  updatePopupScrollAreas(translatePopup);
  translatePopup.style.display = 'flex';
  popupLabelEl.textContent = label;
  popupLangEl.textContent = targetLang;
}

function setChatVisible(visible) {
  if (!chatEl) return;
  chatEl.hidden = !visible;
  updatePopupScrollAreas();
}

function clearChat() {
  chatHistory = [];
  if (chatMessagesEl) chatMessagesEl.textContent = '';
  if (chatInputEl) {
    chatInputEl.value = '';
    chatInputEl.placeholder = CHAT_INPUT_DEFAULT_PLACEHOLDER;
    resizeChatInput();
  }
  setChatInputEnabled(true);
}

function resetSession() {
  sessionContext = null;
  clearComposerAttachments();
  lastCopyText = '';
  setExportMenuVisible(false);
  setButtonCopied(mainCopyBtnEl, false);
  if (mainCopyBtnEl) mainCopyBtnEl.hidden = true;
  clearChat();
  setChatVisible(false);
}

function appendChatMessage(role, text = '', attachments = []) {
  const messageEl = document.createElement('div');
  messageEl.className = `lt-chat-message lt-chat-message-${role}`;

  if (attachments.length) {
    messageEl.appendChild(renderAttachmentList(attachments, { removable: false }));
  }

  const contentEl = document.createElement('div');
  contentEl.className = 'lt-chat-message-content';
  if (role === 'assistant' && text) {
    renderMarkdown(contentEl, text);
  } else {
    contentEl.textContent = text;
  }
  if (role !== 'user' || text) messageEl.appendChild(contentEl);

  if (role === 'assistant') {
    const actionsEl = document.createElement('div');
    actionsEl.className = 'lt-message-actions';
    const copyButton = createAnswerCopyButton();
    copyButton.addEventListener('click', () => copyAnswer(copyButton, getRawText(contentEl)));
    actionsEl.appendChild(copyButton);
    messageEl.appendChild(actionsEl);
  }

  chatMessagesEl.appendChild(messageEl);
  scrollBodyToBottom();
  return contentEl;
}

function setChatInputEnabled(enabled) {
  if (chatSendEl) chatSendEl.disabled = !enabled;
}

function setStopVisible(visible) {
  translatePopup?.classList.toggle('lt-is-streaming', visible);
  if (!stopBtnEl) return;
  stopBtnEl.hidden = !visible;
  if (chatSendEl) chatSendEl.hidden = visible;
}

function stopGeneration() {
  if (!isStreaming) return;

  isStreaming = false;
  activeStreamId++;
  disconnectActivePort();
  setStopVisible(false);
  setChatInputEnabled(true);
  if (activeTargetEl === popupResultEl && getRawText(popupResultEl).trim() && mainCopyBtnEl) {
    mainCopyBtnEl.hidden = false;
  }
  activeTargetEl = null;
}

function createAnswerCopyButton() {
  const button = document.createElement('button');
  button.className = 'lt-answer-copy';
  button.type = 'button';
  button.title = 'Copy answer';
  button.setAttribute('aria-label', 'Copy answer');
  button.innerHTML = `
    <svg class="lt-copy-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>
    <svg class="lt-copy-check" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m20 6-11 11-5-5"/></svg>
  `;
  return button;
}

function setButtonCopied(button, copied) {
  if (!button) return;
  button.classList.toggle('lt-copied', copied);
}

async function copyText(text) {
  if (!text.trim()) return;
  await navigator.clipboard.writeText(text);
}

async function copyAnswer(button, text) {
  try {
    await copyText(text);
    setButtonCopied(button, true);
    setTimeout(() => setButtonCopied(button, false), 1100);
  } catch (err) {
    console.warn('[CS] copy failed:', err.message);
  }
}

function setExportMenuVisible(visible) {
  if (!exportMenuEl) return;
  exportMenuEl.hidden = !visible;
}

function toggleExportMenu() {
  setExportMenuVisible(exportMenuEl.hidden);
}

async function handleExportMenuClick(e) {
  const actionButton = e.target.closest('button[data-export-action]');
  if (!actionButton) return;

  const text = lastCopyText || sessionContext?.lastAnswer || getRawText(popupResultEl);
  if (!text.trim()) return;

  setExportMenuVisible(false);

  if (actionButton.dataset.exportAction === 'save') {
    saveMarkdown(text);
    return;
  }

  try {
    await copyText(text);
  } catch (err) {
    console.warn('[CS] export copy failed:', err.message);
  }
}

function saveMarkdown(text) {
  const title = popupLabelEl?.textContent || 'Result';
  const lang = popupLangEl?.textContent || '';
  const markdown = `# ${title}${lang ? ` (${lang})` : ''}\n\n${text.trim()}\n`;
  const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `local-translator-${Date.now()}.md`;
  link.click();
  URL.revokeObjectURL(url);
}

function getSettings() {
  const defaults = { port: '1234', targetLang: 'русский' };
  const chromeApi = globalThis.chrome;

  if (chromeApi?.storage?.sync) {
    return new Promise((resolve, reject) => {
      chromeApi.storage.sync.get(defaults, (settings) => {
        const err = chromeApi.runtime.lastError;
        if (err) {
          reject(new Error(err.message));
          return;
        }

        resolve(settings);
      });
    });
  }

  return new Promise((resolve, reject) => {
    if (!chromeApi?.runtime?.sendMessage) {
      reject(new Error('Extension API is not available on this page. Reload the page and try again.'));
      return;
    }

    chromeApi.runtime.sendMessage({ action: 'getSettings' }, (response) => {
      const err = chromeApi.runtime.lastError;
      if (err) {
        reject(new Error(err.message));
        return;
      }
      if (response?.error) {
        reject(new Error(response.error));
        return;
      }

      resolve({ ...defaults, ...response });
    });
  });
}

function hideAll() {
  if (translateBtn) translateBtn.style.display = 'none';
  if (translatePopup) translatePopup.style.display = 'none';
  if (popupResultEl) {
    rawTextByEl.delete(popupResultEl);
    popupResultEl.textContent = '';
  }
  if (mainCopyBtnEl) mainCopyBtnEl.hidden = true;
  isStreaming = false;
  setStopVisible(false);
  activeStreamId++;
  disconnectActivePort();
  activeTargetEl = null;
  resetSession();
}

function disconnectActivePort() {
  if (!activePort) return;

  try {
    activePort.disconnect();
  } catch (err) {
    console.warn('[CS] port disconnect failed:', err.message);
  }

  activePort = null;
}

function streamTranslation(payload, options = {}) {
  activeStreamId++;
  const streamId = activeStreamId;
  disconnectActivePort();
  const targetEl = options.targetEl || popupResultEl;
  activeTargetEl = targetEl;

  isStreaming = true;
  setStopVisible(true);
  setChatInputEnabled(false);
  if (targetEl === popupResultEl && mainCopyBtnEl) mainCopyBtnEl.hidden = true;
  showLoading(targetEl);

  try {
    const port = chrome.runtime.connect({ name: 'translator' });
    activePort = port;
    let accumulated = '';

    port.onMessage.addListener((msg) => {
      if (streamId !== activeStreamId) return;

      console.log('[CS] port msg:', msg.action, msg.text ?? msg.error ?? '');
      if (msg.action === 'chunk' && isStreaming) {
        accumulated += msg.text;
        lastCopyText = accumulated;
        console.log('[CS] accumulated so far:', accumulated);
        const pinnedToBottom = isBodyScrolledToBottom();
        renderMarkdown(targetEl, accumulated);
        if (pinnedToBottom && chatMessagesEl?.contains(targetEl)) scrollBodyToBottom();
      } else if (msg.action === 'done') {
        console.log('[CS] done. final translation:', accumulated);
        isStreaming = false;
        activePort = null;
        activeTargetEl = null;
        setStopVisible(false);
        setChatInputEnabled(true);
        if (!accumulated.trim()) {
          showError('Empty model response', targetEl);
        } else {
          if (targetEl === popupResultEl && mainCopyBtnEl) {
            mainCopyBtnEl.hidden = false;
            lastCopyText = accumulated;
          }
          if (options.onComplete) {
            options.onComplete(accumulated);
          }
        }
      } else if (msg.action === 'error') {
        isStreaming = false;
        activePort = null;
        activeTargetEl = null;
        setStopVisible(false);
        setChatInputEnabled(true);
        showError(msg.error || 'Unknown error', targetEl);
      }
    });

    port.onDisconnect.addListener(() => {
      if (streamId !== activeStreamId) return;

      const err = chrome.runtime.lastError?.message;
      activePort = null;
      activeTargetEl = null;
      if (isStreaming) {
        isStreaming = false;
        setStopVisible(false);
        setChatInputEnabled(true);
        if (!accumulated.trim()) {
          showError(err || 'Connection closed', targetEl);
        }
      }
    });

    port.postMessage(payload);
  } catch (err) {
    if (streamId !== activeStreamId) return;

    isStreaming = false;
    activePort = null;
    activeTargetEl = null;
    setStopVisible(false);
    setChatInputEnabled(true);
    if (err.message?.includes('Extension context invalidated')) {
      showError('Extension was updated. Reload the page.', targetEl);
    } else {
      showError(err.message, targetEl);
    }
  }
}

function getActionLabel(action) {
  if (action === 'explain') return 'Explain';
  if (action === 'summarize') return 'Summarize';
  return 'Translate';
}

async function handleTextAction(action) {
  if (!currentSelection) return;

  try {
    const btnLeft = parseInt(translateBtn.style.left);
    const btnTop = parseInt(translateBtn.style.top);
    translateBtn.style.display = 'none';
    resetSession();

    const settings = await getSettings();
    showPopup(btnLeft, btnTop, settings.targetLang, getActionLabel(action));
    clearChat();

    sessionContext = {
      sourceType: 'text',
      action,
      originalText: currentSelection,
      targetLang: settings.targetLang,
      lastAnswer: ''
    };

    streamTranslation({
      action,
      text: currentSelection,
      lmPort: settings.port,
      targetLang: settings.targetLang
    }, {
      onComplete(answer) {
        if (!sessionContext) return;
        sessionContext.lastAnswer = answer;
        lastCopyText = answer;
        setChatVisible(true);
        chatInputEl?.focus();
      }
    });
  } catch (err) {
    showPopup(parseInt(translateBtn.style.left) || 10, parseInt(translateBtn.style.top) || 10, 'unknown', getActionLabel(action));
    showError(err.message || 'Unable to read extension settings');
  }
}

async function handleImageTranslate(imageUrl) {
  try {
    const settings = await getSettings();
    const point = lastContextMenuPoint || {
      x: Math.round(window.innerWidth / 2 - 160),
      y: Math.round(window.innerHeight / 3)
    };

    if (translateBtn) translateBtn.style.display = 'none';
    resetSession();
    showPopup(point.x, point.y, settings.targetLang, 'Translate');
    clearChat();
    sessionContext = {
      sourceType: 'image',
      action: 'translateImage',
      originalText: '',
      targetLang: settings.targetLang,
      lastAnswer: ''
    };

    streamTranslation({
      action: 'translateImage',
      imageUrl,
      lmPort: settings.port,
      targetLang: settings.targetLang
    }, {
      onComplete(answer) {
        if (!sessionContext) return;
        sessionContext.lastAnswer = answer;
        lastCopyText = answer;
        setChatVisible(true);
        chatInputEl?.focus();
      }
    });
  } catch (err) {
    const point = lastContextMenuPoint || { x: 10, y: 10 };
    showPopup(point.x, point.y, 'unknown', 'Translate');
    showError(err.message || 'Unable to read extension settings');
  }
}

function getDefaultQuestion(attachments) {
  if (attachments.some((item) => item.kind === 'image')) {
    return 'Extract all readable text from the attached image(s). If there is no text, describe what is shown.';
  }
  return 'Summarize the attached file(s).';
}

async function handleChatSubmit(e) {
  e.preventDefault();
  if (isStreaming) return;

  const text = chatInputEl.value.trim();
  const attachments = composerAttachments.slice();
  if (!text && !attachments.length) return;

  try {
    const settings = await getSettings();
    if (!sessionContext) {
      sessionContext = {
        sourceType: 'chat',
        action: 'chat',
        originalText: '',
        targetLang: settings.targetLang,
        lastAnswer: ''
      };
    }

    const newImages = attachments.filter((item) => item.kind === 'image').map((item) => item.dataUrl);
    const newFiles = attachments.filter((item) => item.kind === 'file').map(({ name, text: fileText }) => ({ name, text: fileText }));
    // The model sees the session's recent images and files on every turn, not only the first.
    sessionContext.images = [...(sessionContext.images || []), ...newImages].slice(-MAX_SESSION_IMAGES);
    sessionContext.files = [...(sessionContext.files || []), ...newFiles].slice(-3);

    chatInputEl.value = '';
    resizeChatInput();
    clearComposerAttachments();
    appendChatMessage('user', text, attachments);
    const assistantEl = appendChatMessage('assistant');

    const question = text || getDefaultQuestion(attachments);
    const attachmentNote = attachments.length ? ` [attached: ${attachments.map((item) => item.name).join(', ')}]` : '';
    const history = chatHistory.slice(-6);
    chatHistory.push({ role: 'user', content: question + attachmentNote });

    streamTranslation({
      action: 'chat',
      question,
      images: sessionContext.images,
      files: sessionContext.files,
      context: {
        sourceType: sessionContext.sourceType,
        action: sessionContext.action,
        originalText: sessionContext.originalText,
        lastAnswer: sessionContext.lastAnswer,
        pageTitle: document.title,
        pageUrl: location.href,
        history
      },
      lmPort: settings.port,
      targetLang: settings.targetLang
    }, {
      targetEl: assistantEl,
      onComplete(answer) {
        if (!sessionContext) return;
        sessionContext.lastAnswer = answer;
        lastCopyText = answer;
        chatHistory.push({ role: 'assistant', content: answer });
      }
    });
  } catch (err) {
    appendChatMessage('assistant', err.message || 'Unable to send question');
  }
}

// ---------- Composer attachments: file picker, paste, drag & drop, area capture ----------

function setupComposerAttachments(popup) {
  popup.querySelector('.lt-attach-btn').addEventListener('click', () => fileInputEl.click());
  popup.querySelector('.lt-shot-btn').addEventListener('click', attachAreaCapture);
  popup.querySelector('.lt-starters').addEventListener('click', (e) => {
    const starter = e.target.closest('[data-starter]')?.dataset.starter;
    if (starter === 'capture') attachAreaCapture();
    if (starter === 'attach') fileInputEl.click();
    if (starter === 'paste') chatInputEl.focus();
  });

  fileInputEl.addEventListener('change', () => {
    addComposerFiles([...fileInputEl.files]);
    fileInputEl.value = '';
  });

  chatInputEl.addEventListener('paste', (e) => {
    const files = [...(e.clipboardData?.files || [])];
    if (!files.length) return;
    e.preventDefault();
    addComposerFiles(files);
  });

  let dragDepth = 0;
  const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
  popup.addEventListener('dragenter', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    dragDepth++;
    dropOverlayEl.hidden = false;
  });
  popup.addEventListener('dragover', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'copy';
  });
  popup.addEventListener('dragleave', (e) => {
    if (!hasFiles(e)) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (!dragDepth) dropOverlayEl.hidden = true;
  });
  popup.addEventListener('drop', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    e.stopPropagation();
    dragDepth = 0;
    dropOverlayEl.hidden = true;
    setChatVisible(true);
    addComposerFiles([...e.dataTransfer.files]);
  });
}

function attachAreaCapture() {
  startAreaCapture({
    onCapture(imageUrl) {
      addComposerAttachment(makeImageAttachment(imageUrl, 'Screenshot'));
      chatInputEl?.focus();
    },
    onError(err) {
      showComposerNotice(err.message || 'Unable to capture the area.');
    }
  });
}

function makeImageAttachment(dataUrl, name) {
  return { id: nextAttachmentId++, kind: 'image', name, dataUrl };
}

function isTextFile(file) {
  return file.type.startsWith('text/')
    || /^application\/(json|xml|javascript|x-sh|x-yaml|sql)/.test(file.type)
    || TEXT_FILE_PATTERN.test(file.name);
}

// Downscale big images so requests stay small; local vision models choke on huge inputs.
async function fileToImageDataUrl(file) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return file.type === 'image/jpeg' ? canvas.toDataURL('image/jpeg', 0.9) : canvas.toDataURL('image/png');
}

async function addComposerFiles(files) {
  for (const file of files) {
    if (composerAttachments.length >= MAX_ATTACHMENTS) {
      showComposerNotice(`Up to ${MAX_ATTACHMENTS} attachments per message.`);
      return;
    }

    try {
      if (file.type.startsWith('image/')) {
        const dataUrl = await fileToImageDataUrl(file);
        addComposerAttachment(makeImageAttachment(dataUrl, file.name || 'Image'));
      } else if (isTextFile(file)) {
        if (file.size > MAX_TEXT_FILE_BYTES) {
          showComposerNotice(`${file.name} is too large (max ${Math.round(MAX_TEXT_FILE_BYTES / 1024)} KB).`);
          continue;
        }
        const text = await file.text();
        addComposerAttachment({ id: nextAttachmentId++, kind: 'file', name: file.name, size: file.size, text });
      } else {
        showComposerNotice(`${file.name}: only images and text files are supported.`);
      }
    } catch (err) {
      showComposerNotice(`Unable to read ${file.name || 'file'}.`);
    }
  }
}

function addComposerAttachment(attachment) {
  if (composerAttachments.length >= MAX_ATTACHMENTS) {
    showComposerNotice(`Up to ${MAX_ATTACHMENTS} attachments per message.`);
    return;
  }
  composerAttachments.push(attachment);
  renderComposerAttachments();
}

function removeComposerAttachment(id) {
  composerAttachments = composerAttachments.filter((item) => item.id !== id);
  renderComposerAttachments();
}

function clearComposerAttachments() {
  composerAttachments = [];
  renderComposerAttachments();
}

function renderComposerAttachments() {
  if (!attachmentsEl) return;
  attachmentsEl.textContent = '';
  attachmentsEl.hidden = !composerAttachments.length;
  if (composerAttachments.length) {
    attachmentsEl.appendChild(renderAttachmentList(composerAttachments, { removable: true }));
  }
  if (chatInputEl) {
    chatInputEl.placeholder = composerAttachments.length
      ? 'Ask about it, or just send...'
      : (sessionContext ? CHAT_INPUT_DEFAULT_PLACEHOLDER : CHAT_INPUT_EMPTY_PLACEHOLDER);
    resizeChatInput();
  }
}

function formatFileSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  return `${Math.round(bytes / 1024)} KB`;
}

function renderAttachmentList(attachments, { removable }) {
  const listEl = document.createElement('div');
  listEl.className = 'lt-attachment-list';

  for (const attachment of attachments) {
    const itemEl = document.createElement('div');
    itemEl.className = `lt-attachment lt-attachment-${attachment.kind}`;
    itemEl.title = attachment.name;

    if (attachment.kind === 'image') {
      const img = document.createElement('img');
      img.alt = attachment.name;
      img.src = attachment.dataUrl;
      img.addEventListener('error', () => itemEl.classList.add('lt-attachment-broken'));
      itemEl.appendChild(img);
    } else {
      itemEl.innerHTML = `
        <span class="lt-file-icon" aria-hidden="true"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/></svg></span>
        <span class="lt-file-meta"><span class="lt-file-name"></span><span class="lt-file-size"></span></span>
      `;
      itemEl.querySelector('.lt-file-name').textContent = attachment.name;
      itemEl.querySelector('.lt-file-size').textContent = formatFileSize(attachment.size || 0);
    }

    if (removable) {
      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'lt-attachment-remove';
      removeBtn.setAttribute('aria-label', `Remove ${attachment.name}`);
      removeBtn.title = 'Remove';
      removeBtn.innerHTML = '<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>';
      removeBtn.addEventListener('click', () => removeComposerAttachment(attachment.id));
      itemEl.appendChild(removeBtn);
    }

    listEl.appendChild(itemEl);
  }

  return listEl;
}

function showComposerNotice(message) {
  if (!composerNoticeEl) return;
  composerNoticeEl.textContent = message;
  composerNoticeEl.hidden = false;
  clearTimeout(composerNoticeTimer);
  composerNoticeTimer = setTimeout(() => {
    composerNoticeEl.hidden = true;
  }, 4000);
}

// Start an empty chat session (popup button, or a screenshot sent to chat with a custom prompt).
async function openChat({ x, y, settings, attachments = [] } = {}) {
  settings = settings || await getSettings();
  if (translateBtn) translateBtn.style.display = 'none';
  resetSession();
  const point = {
    x: x ?? Math.max(POPUP_MARGIN, window.innerWidth - 400),
    y: y ?? 80
  };
  showPopup(point.x, point.y, settings.targetLang, 'Chat');
  if (popupMode === 'float' && (parseFloat(translatePopup.style.width) || 0) < 400) {
    translatePopup.style.width = '400px';
  }
  if (popupResultEl) {
    rawTextByEl.delete(popupResultEl);
    popupResultEl.textContent = '';
  }
  setChatVisible(true);
  setChatInputEnabled(true);
  setStopVisible(false);
  attachments.forEach(addComposerAttachment);
  renderComposerAttachments();
  chatInputEl?.focus();
}

document.addEventListener('contextmenu', (e) => {
  const image = e.target.closest?.('img');
  if (!image) return;

  lastContextMenuPoint = { x: e.clientX, y: e.clientY };
});

// The popup is a session: only its close button ends it. Clicks and selections elsewhere on
// the page only show or hide the small action bar; a new action replaces the session.
document.addEventListener('mouseup', (e) => {
  if (isDraggingPopup) return;
  if (e.target.closest?.('#lt-capture-overlay')) return;
  if (e.target.closest?.('#lt-popup')) return;

  setTimeout(() => {
    // Clicking the action bar — let the button handlers manage state
    if (e.target.id === 'lt-translate-btn' || e.target.closest?.('#lt-translate-btn')) return;

    const selection = window.getSelection();
    const text = selection && selection.toString().trim();

    if (text && text.length > 2) {
      currentSelection = text;
      const range = selection.getRangeAt(0);
      const rect = range.getBoundingClientRect();
      showButton(rect.left + rect.width / 2 - 50, rect.top);
    } else if (translateBtn) {
      translateBtn.style.display = 'none';
    }
  }, 10);
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && translateBtn) translateBtn.style.display = 'none';
});

document.addEventListener('scroll', () => {
  if (translateBtn) translateBtn.style.display = 'none';
}, { passive: true });

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === 'openChat') {
    openChat();
    sendResponse({ ok: true });
    return false;
  }

  if (message.action === 'startAreaCapture') {
    startAreaCapture();
    sendResponse({ ok: true });
    return false;
  }

  if (message.action !== 'translateImageFromContextMenu' || !message.srcUrl) return;
  handleImageTranslate(message.srcUrl);
});
