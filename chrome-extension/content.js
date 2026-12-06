(function () {
  // Prevent duplicate listeners if content.js is injected multiple times on the same tab
  if (window.__scholarsLedgerInjected) return;
  window.__scholarsLedgerInjected = true;

  const PREDEFINED_CATEGORIES = [
    "Economy & Development",
    "Democracy & Governance",
    "Foreign Policy & Geopolitics",
    "Climate Change & Environment",
    "Technology & Digital Era",
    "Gender & Women Empowerment",
    "Education & Youth",
    "Internal Security & Extremism",
    "Justice & Human Rights",
    "Society & Culture",
    "Islamic Studies (Islamiat)",
    "Miscellaneous"
  ];

  // =========================================================================
  // 1. NON-BLOCKING CORNER TOAST STACK (Shadow DOM)
  // =========================================================================
  let toastShadow = null;
  let toastStackEl = null;
  const toastNodes = new Map();
  const toastTimers = new Map();

  function ensureToastStack() {
    let host = document.getElementById("scholars-ledger-toast-root");
    if (host && toastShadow && toastStackEl) return toastStackEl;

    if (host) host.remove();
    host = document.createElement("div");
    host.id = "scholars-ledger-toast-root";
    document.body.appendChild(host);

    toastShadow = host.attachShadow({ mode: "open" });

    const style = document.createElement("style");
    style.textContent = `
      :host {
        all: initial;
      }
      * {
        box-sizing: border-box;
      }
      .toast-stack {
        position: fixed;
        bottom: 18px;
        right: 18px;
        z-index: 2147483647;
        display: flex;
        flex-direction: column-reverse;
        gap: 10px;
        pointer-events: none;
        max-width: calc(100vw - 36px);
        font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
      }
      .toast-card {
        pointer-events: auto;
        width: 320px;
        max-width: calc(100vw - 36px);
        background: rgba(15, 15, 24, 0.96);
        backdrop-filter: blur(12px);
        border: 1px solid rgba(255, 255, 255, 0.1);
        border-left: 3.5px solid #3B82F6;
        border-radius: 14px;
        padding: 11px 13px;
        box-shadow: 0 12px 28px rgba(0, 0, 0, 0.45);
        color: #F8FAFC;
        display: flex;
        align-items: flex-start;
        gap: 10px;
        opacity: 0;
        transform: translateY(10px) scale(0.97);
        transition: opacity 0.2s ease, transform 0.2s ease;
      }
      .toast-card.visible {
        opacity: 1;
        transform: translateY(0) scale(1);
      }
      .toast-card.state-syncing {
        border-left-color: #3B82F6;
      }
      .toast-card.state-success {
        border-left-color: #10B981;
      }
      .toast-card.state-error {
        border-left-color: #F43F5E;
      }
      .toast-card.state-info {
        border-left-color: #F59E0B;
      }
      .toast-icon {
        width: 18px;
        height: 18px;
        flex-shrink: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        margin-top: 1px;
        font-size: 13px;
        font-weight: 800;
      }
      .spinner {
        width: 14px;
        height: 14px;
        border: 2px solid rgba(96, 165, 250, 0.3);
        border-top-color: #60A5FA;
        border-radius: 50%;
        animation: spin 0.75s linear infinite;
      }
      @keyframes spin {
        to { transform: rotate(360deg); }
      }
      .toast-body {
        flex: 1;
        min-width: 0;
      }
      .toast-title {
        font-size: 12.5px;
        font-weight: 700;
        color: #F8FAFC;
        line-height: 1.3;
        word-break: break-word;
      }
      .toast-detail {
        margin-top: 3px;
        font-size: 11px;
        color: #94A3B8;
        line-height: 1.35;
        word-break: break-word;
      }
      .toast-actions {
        margin-top: 8px;
        display: flex;
        align-items: center;
        gap: 6px;
      }
      .toast-btn {
        border: none;
        border-radius: 7px;
        padding: 4px 10px;
        font-size: 11px;
        font-weight: 600;
        cursor: pointer;
        transition: all 0.15s;
      }
      .toast-btn-retry {
        background: #3B82F6;
        color: #FFFFFF;
      }
      .toast-btn-retry:hover {
        background: #2563EB;
      }
      .toast-btn-dismiss {
        background: rgba(255, 255, 255, 0.08);
        color: #CBD5E1;
      }
      .toast-btn-dismiss:hover {
        background: rgba(255, 255, 255, 0.15);
        color: #FFFFFF;
      }
      .toast-close-x {
        background: transparent;
        border: none;
        color: #64748B;
        cursor: pointer;
        padding: 2px 4px;
        font-size: 13px;
        line-height: 1;
        border-radius: 6px;
        flex-shrink: 0;
      }
      .toast-close-x:hover {
        color: #E2E8F0;
        background: rgba(255, 255, 255, 0.08);
      }
    `;
    toastShadow.appendChild(style);

    toastStackEl = document.createElement("div");
    toastStackEl.className = "toast-stack";
    toastShadow.appendChild(toastStackEl);

    return toastStackEl;
  }

  function removeToast(id) {
    const existingTimer = toastTimers.get(id);
    if (existingTimer) {
      clearTimeout(existingTimer);
      toastTimers.delete(id);
    }
    const el = toastNodes.get(id);
    if (!el) return;
    el.classList.remove("visible");
    setTimeout(() => {
      el.remove();
      toastNodes.delete(id);
    }, 200);
  }

  function scheduleToastAutoDismiss(id, delayMs) {
    const existingTimer = toastTimers.get(id);
    if (existingTimer) clearTimeout(existingTimer);
    const timer = setTimeout(() => removeToast(id), delayMs);
    toastTimers.set(id, timer);
  }

  function upsertToast(toast) {
    const stack = ensureToastStack();
    const id = toast.id || String(Date.now());
    const state = toast.state || "info";

    const existingTimer = toastTimers.get(id);
    if (existingTimer) {
      clearTimeout(existingTimer);
      toastTimers.delete(id);
    }

    let card = toastNodes.get(id);
    const isNew = !card;
    if (!card) {
      card = document.createElement("div");
      toastNodes.set(id, card);
      stack.appendChild(card);
    }

    card.className = `toast-card state-${state}${isNew ? "" : " visible"}`;
    card.textContent = "";

    // Icon
    const iconEl = document.createElement("div");
    iconEl.className = "toast-icon";
    if (state === "syncing") {
      const spinner = document.createElement("div");
      spinner.className = "spinner";
      iconEl.appendChild(spinner);
    } else if (state === "success") {
      iconEl.style.color = "#34D399";
      iconEl.textContent = "✓";
    } else if (state === "error") {
      iconEl.style.color = "#FB7185";
      iconEl.textContent = "!";
    } else {
      iconEl.style.color = "#FBBF24";
      iconEl.textContent = "i";
    }

    // Body (strictly textContent — 100% XSS safe)
    const bodyEl = document.createElement("div");
    bodyEl.className = "toast-body";

    const titleEl = document.createElement("div");
    titleEl.className = "toast-title";
    titleEl.textContent = toast.title || "";
    bodyEl.appendChild(titleEl);

    if (toast.detail) {
      const detailEl = document.createElement("div");
      detailEl.className = "toast-detail";
      detailEl.textContent = toast.detail;
      bodyEl.appendChild(detailEl);
    }

    if (state === "error" && toast.retryPayload) {
      const actionsEl = document.createElement("div");
      actionsEl.className = "toast-actions";

      const retryBtn = document.createElement("button");
      retryBtn.type = "button";
      retryBtn.className = "toast-btn toast-btn-retry";
      retryBtn.textContent = "Retry Now";
      retryBtn.addEventListener("click", () => {
        chrome.runtime.sendMessage({
          action: "RETRY_CAPTURE",
          payload: toast.retryPayload
        });
      });

      const dismissBtn = document.createElement("button");
      dismissBtn.type = "button";
      dismissBtn.className = "toast-btn toast-btn-dismiss";
      dismissBtn.textContent = "Later (in Popup)";
      dismissBtn.addEventListener("click", () => removeToast(id));

      actionsEl.appendChild(retryBtn);
      actionsEl.appendChild(dismissBtn);
      bodyEl.appendChild(actionsEl);
    }

    // Close button
    const closeX = document.createElement("button");
    closeX.type = "button";
    closeX.className = "toast-close-x";
    closeX.title = "Dismiss";
    closeX.textContent = "×";
    closeX.addEventListener("click", () => removeToast(id));

    card.appendChild(iconEl);
    card.appendChild(bodyEl);
    card.appendChild(closeX);

    if (isNew) {
      requestAnimationFrame(() => card.classList.add("visible"));
    }

    // Auto-dismiss success and info toasts without blocking the user
    if (state === "success") {
      scheduleToastAutoDismiss(id, 3000);
    } else if (state === "info") {
      scheduleToastAutoDismiss(id, 3200);
    }
  }

  // Listen for background status updates from service worker
  chrome.runtime.onMessage.addListener((message) => {
    if (message && message.action === "LEDGER_TOAST_UPDATE" && message.toast) {
      upsertToast(message.toast);
    }
  });

  // =========================================================================
  // 2. UNBLURRED CORNER FLOATING CAPTURE CARD (Instant-Dismiss on Submit)
  // =========================================================================
  window.initScholarsLedgerModal = function (selectionText, pageTitle, pageUrl) {
    const existingRoot = document.getElementById("scholars-ledger-modal-root");
    if (existingRoot) {
      existingRoot.remove();
    }

    const root = document.createElement("div");
    root.id = "scholars-ledger-modal-root";
    document.body.appendChild(root);

    const shadow = root.attachShadow({ mode: "open" });

    const style = document.createElement("style");
    style.textContent = `
      :host {
        all: initial;
        display: block;
      }
      * {
        box-sizing: border-box;
      }
      /* Docked bottom-right floating card — NO full-screen backdrop or blur, so article stays readable */
      .dock-card {
        position: fixed;
        bottom: 20px;
        right: 20px;
        z-index: 2147483646;
        width: 400px;
        max-width: calc(100vw - 32px);
        max-height: calc(100vh - 40px);
        background: rgba(16, 15, 25, 0.98);
        backdrop-filter: blur(14px);
        border: 1px solid rgba(99, 102, 241, 0.35);
        box-shadow: 0 20px 44px rgba(0, 0, 0, 0.6), 0 0 0 1px rgba(255, 255, 255, 0.04);
        border-radius: 18px;
        overflow: hidden;
        display: flex;
        flex-direction: column;
        font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
        opacity: 0;
        transform: translateY(14px) scale(0.97);
        transition: opacity 0.18s ease, transform 0.18s ease;
      }
      .dock-card.show {
        opacity: 1;
        transform: translateY(0) scale(1);
      }
      .card-header {
        background: #0A0912;
        padding: 13px 16px;
        border-bottom: 1px solid rgba(255, 255, 255, 0.06);
        display: flex;
        align-items: center;
        justify-content: space-between;
      }
      .header-title {
        display: flex;
        align-items: center;
        gap: 8px;
        color: #F8FAFC;
        font-size: 13.5px;
        font-weight: 700;
      }
      .header-logo {
        color: #818CF8;
        display: flex;
        align-items: center;
      }
      .header-badge {
        font-family: monospace;
        font-size: 8.5px;
        background: rgba(59, 130, 246, 0.18);
        color: #93C5FD;
        padding: 2px 6px;
        border-radius: 5px;
        text-transform: uppercase;
        font-weight: 700;
      }
      .close-btn {
        background: transparent;
        border: none;
        color: #94A3B8;
        cursor: pointer;
        padding: 4px;
        border-radius: 7px;
        display: flex;
        align-items: center;
        justify-content: center;
      }
      .close-btn:hover {
        background: rgba(255, 255, 255, 0.08);
        color: #F1F5F9;
      }
      .card-body {
        padding: 14px 16px;
        overflow-y: auto;
        display: flex;
        flex-direction: column;
        gap: 11px;
      }
      .form-group {
        display: flex;
        flex-direction: column;
        gap: 4px;
      }
      .form-row {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 8px;
      }
      .form-label {
        font-family: monospace;
        font-size: 9.5px;
        font-weight: 700;
        color: #94A3B8;
        text-transform: uppercase;
        letter-spacing: 0.06em;
      }
      .text-input, .textarea-input, .select-input {
        width: 100%;
        background: #171624;
        border: 1px solid #2D2B40;
        border-radius: 9px;
        color: #F8FAFC;
        padding: 8px 10px;
        font-size: 12.5px;
        outline: none;
        transition: border-color 0.15s, background 0.15s;
        font-family: inherit;
      }
      .text-input:focus, .textarea-input:focus, .select-input:focus {
        border-color: #6366F1;
        background: #1C1B2D;
      }
      .textarea-input {
        resize: vertical;
        line-height: 1.45;
      }
      .card-footer {
        padding: 11px 16px 14px 16px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        border-top: 1px solid rgba(255, 255, 255, 0.06);
      }
      .shortcut-hint {
        font-size: 10px;
        color: #64748B;
        font-family: monospace;
      }
      .btn-row {
        display: flex;
        align-items: center;
        gap: 8px;
      }
      .btn {
        padding: 8px 14px;
        border-radius: 9px;
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
        border: none;
        display: inline-flex;
        align-items: center;
        gap: 6px;
        transition: all 0.15s;
      }
      .btn-cancel {
        background: #232232;
        color: #CBD5E1;
        border: 1px solid #2E2C42;
      }
      .btn-cancel:hover {
        background: #2D2B42;
        color: #FFFFFF;
      }
      .btn-submit {
        background: linear-gradient(135deg, #4F46E5 0%, #3B82F6 100%);
        color: #FFFFFF;
      }
      .btn-submit:hover {
        background: linear-gradient(135deg, #5A52F9 0%, #2563EB 100%);
      }
    `;
    shadow.appendChild(style);

    const bookOpenIcon = `<svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>`;
    const sparklesIcon = `<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L21 12l-5.813-1.912a2 2 0 0 1-1.275-1.275L12 3Z"/></svg>`;
    const closeIcon = `<svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>`;

    const card = document.createElement("div");
    card.className = "dock-card";
    card.innerHTML = `
      <div class="card-header">
        <div class="header-title">
          <span class="header-logo">${bookOpenIcon}</span>
          <span>Scholar's Ledger</span>
          <span class="header-badge">Background Sync</span>
        </div>
        <button class="close-btn" id="close-modal-x" type="button" title="Close (Esc)">${closeIcon}</button>
      </div>

      <form id="capture-inline-form">
        <div class="card-body">
          <div class="form-group">
            <label class="form-label" for="evidence-text">Highlighted Evidence</label>
            <textarea class="textarea-input" id="evidence-text" rows="3" required placeholder="Paste or highlight citation text..."></textarea>
          </div>

          <div class="form-group">
            <label class="form-label" for="evidence-remarks">Study Remarks / Context (Optional)</label>
            <textarea class="textarea-input" id="evidence-remarks" rows="2" placeholder="Outline link, counter-argument, or note..."></textarea>
          </div>

          <div class="form-group">
            <label class="form-label" for="evidence-category">Target Category</label>
            <select class="select-input" id="evidence-category"></select>
          </div>

          <div class="form-row">
            <div class="form-group">
              <label class="form-label" for="evidence-publisher">Source Title</label>
              <input class="text-input" type="text" id="evidence-publisher" placeholder="Optional publisher" />
            </div>
            <div class="form-group">
              <label class="form-label" for="evidence-url">Source URL</label>
              <input class="text-input" type="text" id="evidence-url" placeholder="https://..." />
            </div>
          </div>
        </div>

        <div class="card-footer">
          <span class="shortcut-hint">Ctrl+Enter to sync</span>
          <div class="btn-row">
            <button class="btn btn-cancel" id="close-modal-btn" type="button">Cancel</button>
            <button class="btn btn-submit" id="submit-capture-btn" type="submit">
              <span>${sparklesIcon}</span>
              <span>Sync in Background</span>
            </button>
          </div>
        </div>
      </form>
    `;

    shadow.appendChild(card);

    const categorySelect = shadow.getElementById("evidence-category");
    const autoOpt = document.createElement("option");
    autoOpt.value = "";
    autoOpt.textContent = "Auto-Detect Best Fit (Gemini AI)";
    categorySelect.appendChild(autoOpt);
    for (const cat of PREDEFINED_CATEGORIES) {
      const opt = document.createElement("option");
      opt.value = cat;
      opt.textContent = cat;
      categorySelect.appendChild(opt);
    }

    const textInput = shadow.getElementById("evidence-text");
    const publisherInput = shadow.getElementById("evidence-publisher");
    const urlInput = shadow.getElementById("evidence-url");
    const remarksInput = shadow.getElementById("evidence-remarks");
    const form = shadow.getElementById("capture-inline-form");

    textInput.value = selectionText || "";
    publisherInput.value = pageTitle || "";
    urlInput.value =
      pageUrl && (pageUrl.startsWith("http://") || pageUrl.startsWith("https://"))
        ? pageUrl
        : "";

    requestAnimationFrame(() => {
      card.classList.add("show");
      // Focus remarks if text is already highlighted so user can type notes immediately
      if (textInput.value.trim()) {
        remarksInput.focus();
      } else {
        textInput.focus();
      }
    });

    const closeCard = function () {
      document.removeEventListener("keydown", keyListener);
      card.classList.remove("show");
      setTimeout(() => root.remove(), 180);
    };

    const submitNow = function () {
      const rawText = textInput.value.trim();
      if (!rawText) {
        textInput.focus();
        return;
      }

      const payload = {
        text: rawText,
        sourceTitle: publisherInput.value.trim(),
        sourceUrl: urlInput.value.trim(),
        context: remarksInput.value.trim(),
        forcedCategory: categorySelect.value || ""
      };

      // Close card IMMEDIATELY (0ms wait) so study flow is never interrupted!
      closeCard();

      // Background service worker handles Gemini + Google Docs + corner toast
      chrome.runtime.sendMessage({
        action: "ENQUEUE_CAPTURE",
        payload
      });
    };

    const keyListener = function (e) {
      if (e.key === "Escape") {
        closeCard();
      } else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        submitNow();
      }
    };
    document.addEventListener("keydown", keyListener);

    shadow.getElementById("close-modal-x").addEventListener("click", closeCard);
    shadow.getElementById("close-modal-btn").addEventListener("click", closeCard);

    form.addEventListener("submit", function (e) {
      e.preventDefault();
      submitNow();
    });
  };
})();
