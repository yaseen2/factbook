(function () {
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

  window.initScholarsLedgerModal = function (selectionText, pageTitle, pageUrl) {
    // 1. Remove existing modal if any
    const existingRoot = document.getElementById("scholars-ledger-modal-root");
    if (existingRoot) {
      existingRoot.remove();
    }

    // 2. Create Modal Root and Shadow DOM
    const root = document.createElement("div");
    root.id = "scholars-ledger-modal-root";
    document.body.appendChild(root);

    const shadow = root.attachShadow({ mode: "open" });

    // 3. Inject pure CSS (no Tailwind shorthands)
    const style = document.createElement("style");
    style.textContent = `
      :host {
        all: initial;
        display: block;
      }
      * {
        box-sizing: border-box;
      }
      .backdrop {
        position: fixed;
        top: 0;
        left: 0;
        width: 100vw;
        height: 100vh;
        background: rgba(8, 7, 12, 0.72);
        backdrop-filter: blur(4px);
        z-index: 2147483647;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 16px;
        font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
        opacity: 0;
        transition: opacity 0.22s cubic-bezier(0.16, 1, 0.3, 1);
      }
      .backdrop.show {
        opacity: 1;
      }
      .modal-card {
        background: #12111A;
        border: 1px solid rgba(99, 102, 241, 0.28);
        box-shadow: 0 24px 48px -12px rgba(0, 0, 0, 0.65);
        width: 100%;
        max-width: 540px;
        border-radius: 20px;
        overflow: hidden;
        transform: scale(0.95) translateY(10px);
        transition: transform 0.22s cubic-bezier(0.16, 1, 0.3, 1);
        display: flex;
        flex-direction: column;
        max-height: 90vh;
      }
      .backdrop.show .modal-card {
        transform: scale(1) translateY(0);
      }
      .modal-header {
        background: #090810;
        padding: 16px 22px;
        border-bottom: 1px solid rgba(255, 255, 255, 0.06);
        display: flex;
        align-items: center;
        justify-content: space-between;
      }
      .header-title {
        display: flex;
        align-items: center;
        gap: 10px;
        color: #F8FAFC;
        font-size: 15px;
        font-weight: 700;
        letter-spacing: -0.01em;
      }
      .header-logo {
        color: #818CF8;
        display: flex;
        align-items: center;
      }
      .header-badge {
        font-family: monospace;
        font-size: 9px;
        background: rgba(99, 102, 241, 0.16);
        color: #A5B4FC;
        padding: 3px 8px;
        border-radius: 6px;
        text-transform: uppercase;
        font-weight: 700;
        letter-spacing: 0.05em;
      }
      .close-btn {
        background: transparent;
        border: none;
        color: #94A3B8;
        cursor: pointer;
        padding: 6px;
        border-radius: 8px;
        display: flex;
        align-items: center;
        justify-content: center;
        transition: all 0.2s;
      }
      .close-btn:hover {
        background: rgba(255, 255, 255, 0.08);
        color: #F1F5F9;
      }
      .modal-body {
        padding: 20px 22px;
        overflow-y: auto;
        display: flex;
        flex-direction: column;
        gap: 14px;
      }
      .form-group {
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .form-row {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 12px;
      }
      @media (max-width: 520px) {
        .form-row {
          grid-template-columns: 1fr;
        }
      }
      .form-label {
        font-family: monospace;
        font-size: 10px;
        font-weight: 700;
        color: #94A3B8;
        text-transform: uppercase;
        letter-spacing: 0.07em;
      }
      .text-input, .textarea-input, .select-input {
        width: 100%;
        background: #171622;
        border: 1px solid #2D2B3F;
        border-radius: 10px;
        color: #F8FAFC;
        padding: 9px 12px;
        font-size: 13px;
        outline: none;
        transition: all 0.2s;
        font-family: inherit;
      }
      .text-input:focus, .textarea-input:focus, .select-input:focus {
        border-color: #6366F1;
        box-shadow: 0 0 0 2px rgba(99, 102, 241, 0.16);
        background: #1B1A2A;
      }
      .textarea-input {
        resize: vertical;
        line-height: 1.5;
      }
      .status-banner {
        padding: 12px 14px;
        border-radius: 12px;
        font-size: 12px;
        line-height: 1.45;
        display: none;
        align-items: flex-start;
        gap: 10px;
      }
      .status-banner.error {
        display: flex;
        background: rgba(244, 63, 94, 0.12);
        border: 1px solid rgba(244, 63, 94, 0.28);
        color: #FDA4AF;
      }
      .status-banner.warning {
        display: flex;
        background: rgba(245, 158, 11, 0.12);
        border: 1px solid rgba(245, 158, 11, 0.3);
        color: #FCD34D;
      }
      .status-banner.success {
        display: flex;
        background: rgba(16, 185, 129, 0.12);
        border: 1px solid rgba(16, 185, 129, 0.28);
        color: #6EE7B7;
      }
      .banner-icon {
        flex-shrink: 0;
        margin-top: 1px;
      }
      .banner-title {
        font-weight: 700;
        display: block;
      }
      .banner-detail {
        margin-top: 2px;
        font-size: 11.5px;
        opacity: 0.95;
        display: block;
        word-break: break-word;
      }
      .preview-box {
        display: none;
        background: #0D0C14;
        border: 1px solid #2D2B3F;
        border-left: 3px solid #3B82F6;
        border-radius: 12px;
        padding: 14px;
        color: #E2E8F0;
        font-size: 12px;
        line-height: 1.55;
        white-space: pre-wrap;
        max-height: 220px;
        overflow-y: auto;
      }
      .preview-box.visible {
        display: block;
      }
      .modal-footer {
        padding: 14px 22px 20px 22px;
        display: flex;
        align-items: center;
        justify-content: flex-end;
        gap: 10px;
        border-top: 1px solid rgba(255, 255, 255, 0.06);
      }
      .btn {
        padding: 9px 18px;
        border-radius: 10px;
        font-size: 13px;
        font-weight: 600;
        cursor: pointer;
        transition: all 0.2s;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 8px;
        border: none;
      }
      .btn-cancel {
        background: #252433;
        color: #CBD5E1;
        border: 1px solid #2D2B3F;
      }
      .btn-cancel:hover:not(:disabled) {
        background: #2D2C3F;
        color: #F8FAFC;
        border-color: #3B3856;
      }
      .btn-submit {
        background: linear-gradient(135deg, #4F46E5 0%, #3B82F6 100%);
        color: #FFFFFF;
        box-shadow: 0 4px 12px rgba(79, 70, 229, 0.25);
      }
      .btn-submit:hover:not(:disabled) {
        background: linear-gradient(135deg, #5A52F9 0%, #2563EB 100%);
      }
      .btn-success {
        background: linear-gradient(135deg, #059669 0%, #047857 100%);
        color: #FFFFFF;
      }
      .btn:disabled {
        opacity: 0.5;
        cursor: not-allowed;
      }
      .spinner {
        width: 14px;
        height: 14px;
        border: 2px solid rgba(255, 255, 255, 0.3);
        border-top-color: #FFFFFF;
        border-radius: 50%;
        animation: spin 0.8s linear infinite;
      }
      @keyframes spin {
        to { transform: rotate(360deg); }
      }
    `;
    shadow.appendChild(style);

    // 4. Static modal structure (zero untrusted dynamic interpolation)
    const backdrop = document.createElement("div");
    backdrop.className = "backdrop";

    const bookOpenIcon = `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>`;
    const sparklesIcon = `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L21 12l-5.813-1.912a2 2 0 0 1-1.275-1.275L12 3Z"/></svg>`;
    const closeIcon = `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>`;

    backdrop.innerHTML = `
      <div class="modal-card">
        <div class="modal-header">
          <div class="header-title">
            <span class="header-logo">${bookOpenIcon}</span>
            <span>Scholar's Ledger</span>
            <span class="header-badge">Capture Mode</span>
          </div>
          <button class="close-btn" id="close-modal-x" type="button" title="Close Panel">${closeIcon}</button>
        </div>

        <form id="capture-inline-form">
          <div class="modal-body">
            <div class="status-banner" id="status-display-banner"></div>
            <div class="preview-box" id="card-preview-box"></div>

            <div id="form-fields-container" style="display:flex;flex-direction:column;gap:14px;">
              <div class="form-group">
                <label class="form-label" for="evidence-text">Highlighted Text Evidence</label>
                <textarea class="textarea-input" id="evidence-text" rows="4" required placeholder="Paste or highlight citation text..."></textarea>
              </div>

              <div class="form-group">
                <label class="form-label" for="evidence-category">Target Category</label>
                <select class="select-input" id="evidence-category"></select>
              </div>

              <div class="form-row">
                <div class="form-group">
                  <label class="form-label" for="evidence-publisher">Source Publisher / Title</label>
                  <input class="text-input" type="text" id="evidence-publisher" placeholder="Optional publisher/title" />
                </div>

                <div class="form-group">
                  <label class="form-label" for="evidence-url">Source URL (Optional)</label>
                  <input class="text-input" type="text" id="evidence-url" placeholder="https://..." />
                </div>
              </div>

              <div class="form-group">
                <label class="form-label" for="evidence-remarks">Study Remarks / Context (Optional)</label>
                <textarea class="textarea-input" id="evidence-remarks" rows="2" placeholder="Key connection, outline target, or notes..."></textarea>
              </div>
            </div>
          </div>

          <div class="modal-footer">
            <button class="btn btn-cancel" id="copy-preview-btn" type="button" style="display:none;">Copy Card</button>
            <button class="btn btn-cancel" id="close-modal-btn" type="button">Cancel</button>
            <button class="btn btn-submit" id="submit-capture-btn" type="submit">
              <span class="btn-icon">${sparklesIcon}</span>
              <span class="btn-text">Structure &amp; Sync</span>
            </button>
          </div>
        </form>
      </div>
    `;

    shadow.appendChild(backdrop);

    // 5. Populate category dropdown safely via DOM APIs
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
    const fieldsContainer = shadow.getElementById("form-fields-container");
    const previewBox = shadow.getElementById("card-preview-box");
    const copyPreviewBtn = shadow.getElementById("copy-preview-btn");
    const closeBtn = shadow.getElementById("close-modal-btn");
    const submitBtn = shadow.getElementById("submit-capture-btn");
    const statusBanner = shadow.getElementById("status-display-banner");

    textInput.value = selectionText || "";
    publisherInput.value = pageTitle || "";
    // Only prefill HTTP/HTTPS URLs; leave local file:// paths blank so we don't attach broken file links
    urlInput.value = pageUrl && (pageUrl.startsWith("http://") || pageUrl.startsWith("https://"))
      ? pageUrl
      : "";

    let isBusy = false;
    let lastFormattedText = "";

    requestAnimationFrame(() => {
      backdrop.classList.add("show");
      textInput.focus();
    });

    const closeModal = function () {
      if (isBusy) return;
      document.removeEventListener("keydown", escListener);
      backdrop.classList.remove("show");
      setTimeout(() => {
        root.remove();
      }, 220);
    };

    const escListener = function (e) {
      if (e.key === "Escape" && !isBusy) {
        closeModal();
      }
    };
    document.addEventListener("keydown", escListener);

    backdrop.addEventListener("click", function (e) {
      if (e.target === backdrop && !isBusy) {
        closeModal();
      }
    });

    shadow.getElementById("close-modal-x").addEventListener("click", closeModal);
    closeBtn.addEventListener("click", closeModal);

    copyPreviewBtn.addEventListener("click", function () {
      if (!lastFormattedText) return;
      navigator.clipboard.writeText(lastFormattedText).then(() => {
        copyPreviewBtn.textContent = "Copied!";
        setTimeout(() => {
          copyPreviewBtn.textContent = "Copy Card";
        }, 1800);
      });
    });

    // Safe XSS-proof status banner renderer using textContent only
    function renderBanner(kind, titleText, detailText) {
      statusBanner.textContent = "";
      statusBanner.className = `status-banner ${kind}`;
      statusBanner.style.display = "flex";

      const iconWrap = document.createElement("span");
      iconWrap.className = "banner-icon";
      iconWrap.textContent = kind === "error" ? "!" : kind === "warning" ? "⚠" : "✓";

      const textWrap = document.createElement("div");
      const titleEl = document.createElement("span");
      titleEl.className = "banner-title";
      titleEl.textContent = titleText;

      const detailEl = document.createElement("span");
      detailEl.className = "banner-detail";
      detailEl.textContent = detailText;

      textWrap.appendChild(titleEl);
      textWrap.appendChild(detailEl);
      statusBanner.appendChild(iconWrap);
      statusBanner.appendChild(textWrap);
    }

    function setInputsDisabled(disabled) {
      textInput.disabled = disabled;
      categorySelect.disabled = disabled;
      publisherInput.disabled = disabled;
      urlInput.disabled = disabled;
      remarksInput.disabled = disabled;
      submitBtn.disabled = disabled;
      closeBtn.disabled = disabled;
    }

    const form = shadow.getElementById("capture-inline-form");
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      if (isBusy) return;
      isBusy = true;

      setInputsDisabled(true);
      submitBtn.querySelector(".btn-icon").innerHTML = `<div class="spinner"></div>`;
      submitBtn.querySelector(".btn-text").textContent = "Structuring & Syncing...";
      statusBanner.style.display = "none";

      chrome.runtime.sendMessage(
        {
          action: "SUBMIT_CAPTURE",
          payload: {
            text: textInput.value,
            sourceTitle: publisherInput.value.trim(),
            sourceUrl: urlInput.value.trim(),
            context: remarksInput.value.trim(),
            forcedCategory: categorySelect.value || undefined
          }
        },
        function (response) {
          isBusy = false;
          if (chrome.runtime.lastError) {
            showError(`Extension communication failure: ${chrome.runtime.lastError.message}`);
            return;
          }

          if (response && response.success) {
            showSuccess(response.data);
          } else {
            showError(
              response && response.error
                ? response.error
                : "Failed to reach Ledger server. Verify Domain URL and Access Token in the extension popup."
            );
          }
        }
      );
    });

    function showError(errText) {
      setInputsDisabled(false);
      submitBtn.querySelector(".btn-icon").innerHTML = sparklesIcon;
      submitBtn.querySelector(".btn-text").textContent = "Structure & Sync";
      renderBanner("error", "Submission Error", String(errText));
    }

    function showSuccess(data) {
      const result = (data && data.result) || {};
      const categoriesList = Array.isArray(result.categories) ? result.categories : [];
      const syncMeta = Array.isArray(result.syncMeta) ? result.syncMeta : [];
      lastFormattedText = result.formattedText || "";

      const successes = syncMeta.filter((s) => s.status === "success");
      const fails = syncMeta.filter((s) => s.status === "failed");

      let detailParts = [];
      if (categoriesList.length > 0) {
        detailParts.push(`Category: ${categoriesList.join(", ")}.`);
      }
      if (successes.length > 0) {
        const tabs = successes
          .map((s) => s.matchedTabTitle || s.category)
          .join(", ");
        const usedFallback = successes.some((s) => s.fallbackUsed);
        detailParts.push(
          usedFallback
            ? `Synced to fallback tab: ${tabs}.`
            : `Synced to Google Doc tab: ${tabs}.`
        );
      }
      if (fails.length > 0) {
        const reasons = fails.map((f) => f.details || f.category).join("; ");
        detailParts.push(`Google Docs sync error: ${reasons}`);
      }

      if (fails.length > 0) {
        renderBanner("warning", "Structured (Google Docs Sync Failed)", detailParts.join(" "));
      } else {
        renderBanner("success", "Captured & Synced!", detailParts.join(" "));
      }

      // Show generated card preview cleanly
      if (lastFormattedText) {
        previewBox.textContent = lastFormattedText;
        previewBox.classList.add("visible");
        fieldsContainer.style.display = "none";
        copyPreviewBtn.style.display = "inline-flex";
      }

      closeBtn.disabled = false;
      closeBtn.textContent = "Done";
      submitBtn.style.display = "none";
    }
  };
})();
