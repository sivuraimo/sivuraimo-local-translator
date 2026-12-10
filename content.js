// Page side of the translator: the action bar over selected text and the area-capture overlay.
// The chat itself lives in the extension's side panel; this script only sends it requests.

(() => {
  // The side panel may inject this script into tabs opened before the extension loaded.
  if (window.__localTranslatorLoaded) return;
  window.__localTranslatorLoaded = true;

  let actionBar = null;
  let currentSelection = '';
  let captureOverlayEl = null;

  // ---------- Talking to the extension ----------

  function sendMessage(message) {
    return new Promise((resolve, reject) => {
      try {
        chrome.runtime.sendMessage(message, (response) => {
          const err = chrome.runtime.lastError;
          if (err) reject(new Error(err.message));
          else if (response?.error) reject(new Error(response.error));
          else resolve(response);
        });
      } catch (err) {
        // "Extension context invalidated" after the extension is reloaded.
        reject(err);
      }
    });
  }

  // Must run synchronously inside the click handler: Chrome opens the side panel only in
  // response to a user gesture.
  function sendToPanel(request, { open = true } = {}) {
    sendMessage({ action: 'panelRequest', open, request })
      .catch((err) => console.warn('[Translator] unable to reach the side panel:', err.message));
  }

  // ---------- Modal-heavy sites ----------

  // Sites with modal dialogs (Radix UI on Mobbin, etc.) set `pointer-events: none` on <body>
  // and close the dialog on pointerdown/focusin outside it. Keep our UI's events to ourselves.
  function shieldFromPageModals(el) {
    for (const type of ['pointerdown', 'focusin', 'keydown', 'keyup']) {
      el.addEventListener(type, (e) => e.stopPropagation());
    }
  }

  // ---------- Selection action bar ----------

  function createActionBar() {
    const bar = document.createElement('div');
    bar.id = 'lt-translate-btn';
    bar.innerHTML = `
      <button type="button" class="lt-action-btn" data-action="translate">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M5 8l6 6"/><path d="M4 14l6-6 2-2"/><path d="M2 5h12"/><path d="M7 2h1"/><path d="M22 22l-5-10-5 10"/><path d="M14 18h6"/></svg>
        Translate
      </button>
      <button type="button" class="lt-action-btn" data-action="explain">Explain</button>
      <button type="button" class="lt-action-btn" data-action="summarize">Summarize</button>
    `;
    // Keep the page selection while clicking the bar.
    bar.addEventListener('mousedown', (e) => e.preventDefault());
    bar.addEventListener('click', (e) => {
      const button = e.target.closest?.('.lt-action-btn');
      if (!button || !currentSelection) return;
      sendToPanel({ type: 'text', action: button.dataset.action, text: currentSelection });
      hideActionBar();
    });
    shieldFromPageModals(bar);
    document.body.appendChild(bar);
    return bar;
  }

  function showActionBar(x, y) {
    if (!actionBar) actionBar = createActionBar();
    actionBar.style.left = Math.max(10, Math.min(x, window.innerWidth - 280)) + 'px';
    actionBar.style.top = Math.max(10, y - 48) + 'px';
    actionBar.style.display = 'flex';
  }

  function hideActionBar() {
    if (actionBar) actionBar.style.display = 'none';
  }

  document.addEventListener('mouseup', (e) => {
    if (e.target.closest?.('#lt-capture-overlay, #lt-translate-btn')) return;

    setTimeout(() => {
      const selection = window.getSelection();
      const text = selection && selection.toString().trim();
      if (text && text.length > 2) {
        currentSelection = text;
        const rect = selection.getRangeAt(0).getBoundingClientRect();
        showActionBar(rect.left + rect.width / 2 - 110, rect.top);
      } else {
        hideActionBar();
      }
    }, 10);
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') hideActionBar();
  });

  document.addEventListener('scroll', hideActionBar, { passive: true });

  // ---------- Area capture ----------

  function waitForRepaint() {
    return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  }

  function clamp(value, min, max) {
    return Math.min(Math.max(value, min), max);
  }

  function clampRectToViewport(rect) {
    const left = Math.max(0, rect.left);
    const top = Math.max(0, rect.top);
    const right = Math.min(window.innerWidth, rect.right);
    const bottom = Math.min(window.innerHeight, rect.bottom);
    return { left, top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
  }

  // Grab a viewport rect as a PNG data URL (the background crops captureVisibleTab).
  async function captureRect(rect) {
    await waitForRepaint();
    const response = await sendMessage({
      action: 'captureAreaImage',
      rect,
      devicePixelRatio: window.devicePixelRatio || 1
    });
    if (!response?.imageUrl) throw new Error('Unable to capture selected area.');
    return response.imageUrl;
  }

  // mode 'actions': show a toolbar (Translate / Explain / Extract / Ask) after selecting.
  // mode 'attach': capture right away and attach the image to the panel's composer.
  function startAreaCapture({ mode = 'actions' } = {}) {
    if (captureOverlayEl) return;
    hideActionBar();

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
        <button type="button" class="lt-action-btn" data-capture-action="custom" title="Attach to the chat and ask your own question">Ask in chat</button>
        <button type="button" class="lt-action-btn lt-capture-cancel">Cancel</button>
      </div>
    `;
    shieldFromPageModals(overlay);
    document.body.appendChild(overlay);
    captureOverlayEl = overlay;

    const selectionEl = overlay.querySelector('.lt-capture-selection');
    const toolbarEl = overlay.querySelector('.lt-capture-toolbar');
    const state = { dragging: false, startX: 0, startY: 0, rect: null };

    const setSelectionRect = (rect) => {
      selectionEl.style.left = `${rect.left}px`;
      selectionEl.style.top = `${rect.top}px`;
      selectionEl.style.width = `${rect.width}px`;
      selectionEl.style.height = `${rect.height}px`;
    };

    const positionToolbar = (rect) => {
      const width = toolbarEl.offsetWidth || 380;
      const height = toolbarEl.offsetHeight || 40;
      const margin = 10;
      const left = clamp(rect.left + rect.width / 2 - width / 2, margin, Math.max(margin, window.innerWidth - width - margin));
      const below = rect.top + rect.height + 12;
      const top = below + height <= window.innerHeight - margin ? below : Math.max(margin, rect.top - height - 12);
      toolbarEl.style.left = `${left}px`;
      toolbarEl.style.top = `${top}px`;
    };

    const cleanup = () => {
      overlay.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('mouseup', onMouseUp);
      document.removeEventListener('keydown', onKeyDown, true);
      overlay.remove();
      captureOverlayEl = null;
    };

    const captureAndSend = async (rect, buildRequest, options) => {
      try {
        const imageUrl = await captureRect(rect);
        sendToPanel(buildRequest(imageUrl), options);
      } catch (err) {
        sendToPanel({ type: 'error', message: err.message || 'Unable to capture the area.' }, options);
      }
    };

    const onKeyDown = (e) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      cleanup();
    };

    const onMouseDown = (e) => {
      if (e.button !== 0 || e.target.closest('.lt-capture-toolbar')) return;
      state.dragging = true;
      state.startX = e.clientX;
      state.startY = e.clientY;
      state.rect = null;
      selectionEl.hidden = false;
      toolbarEl.hidden = true;
      setSelectionRect({ left: e.clientX, top: e.clientY, width: 0, height: 0 });
      e.preventDefault();
    };

    const onMouseMove = (e) => {
      if (!state.dragging) return;
      state.rect = clampRectToViewport({
        left: Math.min(state.startX, e.clientX),
        top: Math.min(state.startY, e.clientY),
        right: Math.max(state.startX, e.clientX),
        bottom: Math.max(state.startY, e.clientY)
      });
      setSelectionRect(state.rect);
    };

    const onMouseUp = () => {
      if (!state.dragging) return;
      state.dragging = false;

      if (!state.rect || state.rect.width < 8 || state.rect.height < 8) {
        cleanup();
        return;
      }

      if (mode === 'attach') {
        const rect = { ...state.rect };
        cleanup();
        captureAndSend(rect, (imageUrl) => ({ type: 'attach', imageUrl }), { open: false });
        return;
      }

      toolbarEl.hidden = false;
      positionToolbar(state.rect);
    };

    // Keep focus where it is so a page's focus trap does not react to the toolbar.
    toolbarEl.addEventListener('mousedown', (e) => e.preventDefault());
    toolbarEl.addEventListener('click', (e) => {
      if (e.target.closest('.lt-capture-cancel')) {
        cleanup();
        return;
      }
      const button = e.target.closest('button[data-capture-action]');
      if (!button || !state.rect) return;
      const action = button.dataset.captureAction;
      const rect = { ...state.rect };
      // Open the panel now, while this click still counts as a user gesture.
      sendMessage({ action: 'openSidePanel' }).catch(() => {});
      cleanup();
      captureAndSend(rect, (imageUrl) => ({ type: 'capture', action, imageUrl }), { open: false });
    });

    overlay.addEventListener('mousedown', onMouseDown);
    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('mouseup', onMouseUp);
    document.addEventListener('keydown', onKeyDown, true);
  }

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.action === 'startAreaCapture') {
      startAreaCapture({ mode: message.mode || 'actions' });
      sendResponse({ ok: true });
    }
    return false;
  });
})();
