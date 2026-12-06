// Register Context Menu on Install
chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: "capture-evidence",
      title: "Send to Scholar's Ledger",
      contexts: ["selection"]
    });
  });
});

function isRestrictedUrl(url) {
  if (!url) return false;
  return (
    url.startsWith("edge://") ||
    url.startsWith("chrome://") ||
    url.startsWith("about:") ||
    url.startsWith("chrome-extension://") ||
    url.startsWith("edge-extension://") ||
    url.startsWith("devtools://") ||
    url.startsWith("view-source:") ||
    url.includes("microsoftedge.microsoft.com") ||
    url.includes("chromewebstore.google.com")
  );
}

async function resolveValidTab(tab) {
  let targetTab = tab;
  if (!targetTab || typeof targetTab.id !== "number" || targetTab.id < 0) {
    try {
      const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
      targetTab = activeTab;
    } catch (e) {
      console.warn("Could not query active tab:", e);
    }
  }
  if (!targetTab || typeof targetTab.id !== "number" || targetTab.id < 0) {
    return null;
  }
  return targetTab;
}

async function openCaptureModalInTab(tab, fallbackSelectionText) {
  const targetTab = await resolveValidTab(tab);
  if (!targetTab) {
    console.warn("Scholar's Ledger: No valid active tab found.");
    return;
  }

  const url = targetTab.url || "";
  if (isRestrictedUrl(url)) {
    console.warn("Scholar's Ledger: Cannot inject into browser internal or store pages:", url);
    return;
  }

  try {
    await chrome.scripting.executeScript({
      target: { tabId: targetTab.id },
      files: ["content.js"]
    });

    await chrome.scripting.executeScript({
      target: { tabId: targetTab.id },
      func: (selectionFallback, pageTitle, pageUrl) => {
        // Prefer DOM selection to preserve paragraph line breaks; fall back to context menu text (e.g. PDF viewer)
        let selected = "";
        try {
          selected = window.getSelection ? window.getSelection().toString().trim() : "";
        } catch (_) {
          selected = "";
        }
        const finalSelection = selected || (selectionFallback || "").trim();

        if (typeof window.initScholarsLedgerModal === "function") {
          window.initScholarsLedgerModal(finalSelection, pageTitle, pageUrl);
        } else {
          console.error("initScholarsLedgerModal is not defined.");
        }
      },
      args: [fallbackSelectionText || "", targetTab.title || "", url]
    });
  } catch (err) {
    if (url.startsWith("file:///")) {
      console.warn(
        "Scholar's Ledger: To capture text from local files or PDFs, enable 'Allow access to file URLs' in extension Details."
      );
    }
    console.error("Failed to inject Scholar's Ledger content script:", err);
  }
}

// Handle Context Menu clicks
chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== "capture-evidence") return;
  await openCaptureModalInTab(tab, info.selectionText || "");
});

// Handle Keyboard Shortcut (Alt+Shift+C)
chrome.commands.onCommand.addListener(async (command) => {
  if (command !== "capture-selection") return;
  await openCaptureModalInTab(null, "");
});

// Route capture API calls via background worker to bypass page CORS/CSP restrictions
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === "SUBMIT_CAPTURE") {
    chrome.storage.local.get(
      [
        "ledgerUrl",
        "fb_token",
        "fb_keys",
        "fb_doc_id",
        "fb_sa",
        "fb_prompt",
        "fb_model"
      ],
      (settings) => {
        const ledgerUrl = (settings.ledgerUrl || "https://factbook-orcin.vercel.app").replace(/\/$/, "");
        const keysStr = settings.fb_keys || "";
        const geminiKeys = keysStr
          .split("\n")
          .map((k) => k.trim())
          .filter(Boolean);

        const requestId =
          typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
            ? crypto.randomUUID()
            : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

        const headers = {
          "Content-Type": "application/json"
        };
        if (settings.fb_token && settings.fb_token.trim()) {
          headers["Authorization"] = `Bearer ${settings.fb_token.trim()}`;
        }

        const requestBody = {
          id: requestId,
          text: message.payload.text,
          sourceUrl: message.payload.sourceUrl || undefined,
          sourceTitle: message.payload.sourceTitle || undefined,
          context: message.payload.context || undefined,
          forcedCategory: message.payload.forcedCategory || undefined,
          settings: {
            model: settings.fb_model || "gemini-3.5-flash",
            geminiKeys: geminiKeys.length > 0 ? geminiKeys : undefined,
            googleDocId:
              settings.fb_doc_id && settings.fb_doc_id.trim()
                ? settings.fb_doc_id.trim()
                : undefined,
            serviceAccount:
              settings.fb_sa && settings.fb_sa.trim()
                ? settings.fb_sa.trim()
                : undefined,
            customPrompt:
              settings.fb_prompt && settings.fb_prompt.trim()
                ? settings.fb_prompt.trim()
                : undefined
          }
        };

        fetch(`${ledgerUrl}/api/capture`, {
          method: "POST",
          headers,
          body: JSON.stringify(requestBody)
        })
          .then(async (response) => {
            const data = await response.json().catch(() => ({}));
            if (!response.ok) {
              sendResponse({
                success: false,
                error: data.error || `Server returned status ${response.status}`
              });
            } else {
              sendResponse({ success: true, data });
            }
          })
          .catch((error) => {
            console.error("Capture API request failed:", error);
            sendResponse({
              success: false,
              error:
                error.message ||
                "Network error. Is your Ledger server running and accessible?"
            });
          });
      }
    );

    return true;
  }
});
