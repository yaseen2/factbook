// Background Service Worker for Scholar's Ledger Capture v1.2
// Supports instant-dismiss fire-and-forget captures, zero-modal Quick Capture,
// concurrent job tracking, resilient corner toasts, and a persistent failed-capture retry queue.

let inFlightCount = 0;
let badgeFlashTimer = null;

// Register Context Menus on Install / Startup
function registerContextMenus() {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: "quick-capture-evidence",
      title: "⚡ Quick Capture to Scholar's Ledger",
      contexts: ["selection"]
    });
    chrome.contextMenus.create({
      id: "capture-evidence",
      title: "Send to Scholar's Ledger (Add Remarks)...",
      contexts: ["selection"]
    });
  });
}

chrome.runtime.onInstalled.addListener(() => {
  registerContextMenus();
  refreshBadge();
});

chrome.runtime.onStartup.addListener(() => {
  refreshBadge();
});

function isRestrictedUrl(url) {
  if (!url) return true;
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

async function ensureContentScript(tabId) {
  await chrome.scripting.executeScript({
    target: { tabId },
    files: ["content.js"]
  });
}

async function getFailedCaptures() {
  return new Promise((resolve) => {
    chrome.storage.local.get(["failedCaptures"], (res) => {
      resolve(Array.isArray(res.failedCaptures) ? res.failedCaptures : []);
    });
  });
}

async function saveFailedCaptures(list) {
  return new Promise((resolve) => {
    chrome.storage.local.set({ failedCaptures: list }, () => resolve());
  });
}

async function upsertFailedCapture(item) {
  const existing = await getFailedCaptures();
  const filtered = existing.filter((x) => x.id !== item.id);
  filtered.unshift(item);
  await saveFailedCaptures(filtered.slice(0, 50));
}

async function removeFailedCapture(id) {
  const existing = await getFailedCaptures();
  const filtered = existing.filter((x) => x.id !== id);
  if (filtered.length !== existing.length) {
    await saveFailedCaptures(filtered);
  }
}

async function refreshBadge(flashSuccess = false) {
  if (badgeFlashTimer) {
    clearTimeout(badgeFlashTimer);
    badgeFlashTimer = null;
  }

  const failed = await getFailedCaptures();

  if (inFlightCount > 0) {
    chrome.action.setBadgeBackgroundColor({ color: "#3B82F6" });
    chrome.action.setBadgeText({ text: String(inFlightCount) });
    return;
  }

  if (failed.length > 0) {
    chrome.action.setBadgeBackgroundColor({ color: "#EF4444" });
    chrome.action.setBadgeText({ text: `!${failed.length}` });
    return;
  }

  if (flashSuccess) {
    chrome.action.setBadgeBackgroundColor({ color: "#10B981" });
    chrome.action.setBadgeText({ text: "✓" });
    badgeFlashTimer = setTimeout(() => {
      chrome.action.setBadgeText({ text: "" });
      badgeFlashTimer = null;
    }, 2600);
    return;
  }

  chrome.action.setBadgeText({ text: "" });
}

// Delivers a corner toast update to the originating tab (or active tab if user switched tabs)
async function notifyToast(preferredTabId, toastPayload) {
  const trySend = async (tabId) => {
    if (typeof tabId !== "number" || tabId < 0) return false;
    try {
      await chrome.tabs.sendMessage(tabId, {
        action: "LEDGER_TOAST_UPDATE",
        toast: toastPayload
      });
      return true;
    } catch {
      try {
        const tab = await chrome.tabs.get(tabId);
        if (!tab || isRestrictedUrl(tab.url || "")) return false;
        await ensureContentScript(tabId);
        await chrome.tabs.sendMessage(tabId, {
          action: "LEDGER_TOAST_UPDATE",
          toast: toastPayload
        });
        return true;
      } catch {
        return false;
      }
    }
  };

  if (await trySend(preferredTabId)) return;

  // Fallback to currently active tab if the user switched/closed the original tab
  try {
    const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (activeTab && activeTab.id !== preferredTabId && !isRestrictedUrl(activeTab.url || "")) {
      await trySend(activeTab.id);
    }
  } catch {
    // Badge still reflects status if no injectable tab is open
  }
}

async function getExtensionSettings() {
  return new Promise((resolve) => {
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
      (settings) => resolve(settings || {})
    );
  });
}

function makeSnippet(text) {
  const clean = (text || "").replace(/\s+/g, " ").trim();
  return clean.length > 72 ? `${clean.slice(0, 72)}…` : clean;
}

// Fire-and-forget background capture execution
async function runBackgroundCapture(originTabId, payload) {
  const jobId =
    payload.id ||
    (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`);

  const cleanText = (payload.text || "").trim();
  if (!cleanText) {
    await notifyToast(originTabId, {
      id: jobId,
      state: "info",
      title: "Nothing Highlighted",
      detail: "Highlight text first, then press Alt+Shift+Q (quick) or Alt+Shift+C (with remarks)."
    });
    return { success: false, error: "Empty text" };
  }

  const normalizedPayload = {
    id: jobId,
    text: cleanText,
    sourceTitle: (payload.sourceTitle || "").trim(),
    sourceUrl: (payload.sourceUrl || "").trim(),
    context: (payload.context || "").trim(),
    forcedCategory: (payload.forcedCategory || "").trim()
  };

  await removeFailedCapture(jobId);

  inFlightCount += 1;
  await refreshBadge();

  await notifyToast(originTabId, {
    id: jobId,
    state: "syncing",
    title: "Syncing to Scholar's Ledger…",
    detail: makeSnippet(cleanText)
  });

  try {
    const settings = await getExtensionSettings();
    const ledgerUrl = (settings.ledgerUrl || "https://factbook-orcin.vercel.app").replace(/\/$/, "");
    const geminiKeys = (settings.fb_keys || "")
      .split("\n")
      .map((k) => k.trim())
      .filter(Boolean);

    const headers = { "Content-Type": "application/json" };
    if (settings.fb_token && settings.fb_token.trim()) {
      headers["Authorization"] = `Bearer ${settings.fb_token.trim()}`;
    }

    const requestBody = {
      id: jobId,
      text: normalizedPayload.text,
      sourceUrl: normalizedPayload.sourceUrl || undefined,
      sourceTitle: normalizedPayload.sourceTitle || undefined,
      context: normalizedPayload.context || undefined,
      forcedCategory: normalizedPayload.forcedCategory || undefined,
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

    const response = await fetch(`${ledgerUrl}/api/capture`, {
      method: "POST",
      headers,
      body: JSON.stringify(requestBody)
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      throw new Error(data.error || `Server returned HTTP ${response.status}`);
    }

    const result = data.result || {};
    const categories = Array.isArray(result.categories) ? result.categories : [];
    const syncMeta = Array.isArray(result.syncMeta) ? result.syncMeta : [];
    const firstSync = syncMeta[0] || null;

    if (result.docSyncAttempted && !result.docSyncOk) {
      const reason =
        (firstSync && firstSync.details) || "Google Docs sync failed (saved to retry queue).";
      throw new Error(reason);
    }

    const tabLabel = (firstSync && firstSync.matchedTabTitle) || categories[0] || "Scholar's Ledger";
    const fallbackNote = firstSync && firstSync.fallbackUsed ? " (fallback tab)" : "";

    inFlightCount = Math.max(0, inFlightCount - 1);
    await refreshBadge(true);

    await notifyToast(originTabId, {
      id: jobId,
      state: "success",
      title: `Synced → ${tabLabel}${fallbackNote}`,
      detail: makeSnippet(cleanText)
    });

    return { success: true, data };
  } catch (err) {
    const errorMsg = err?.message || "Network error. Check Ledger URL & Access Token.";

    await upsertFailedCapture({
      ...normalizedPayload,
      error: errorMsg,
      timestamp: Date.now()
    });

    inFlightCount = Math.max(0, inFlightCount - 1);
    await refreshBadge(false);

    await notifyToast(originTabId, {
      id: jobId,
      state: "error",
      title: "Capture Sync Failed",
      detail: errorMsg,
      retryPayload: normalizedPayload
    });

    return { success: false, error: errorMsg };
  }
}

async function openCaptureCardInTab(tab, fallbackSelectionText) {
  const targetTab = await resolveValidTab(tab);
  if (!targetTab) return;

  const url = targetTab.url || "";
  if (isRestrictedUrl(url)) {
    console.warn("Scholar's Ledger: Cannot inject into browser internal or store pages:", url);
    return;
  }

  try {
    await ensureContentScript(targetTab.id);

    await chrome.scripting.executeScript({
      target: { tabId: targetTab.id },
      func: (selectionFallback, pageTitle, pageUrl) => {
        let selected = "";
        try {
          selected = window.getSelection ? window.getSelection().toString().trim() : "";
        } catch {
          selected = "";
        }
        const finalSelection = selected || (selectionFallback || "").trim();

        if (typeof window.initScholarsLedgerModal === "function") {
          window.initScholarsLedgerModal(finalSelection, pageTitle, pageUrl);
        }
      },
      args: [fallbackSelectionText || "", targetTab.title || "", url]
    });
  } catch (err) {
    if (url.startsWith("file:///")) {
      console.warn(
        "Scholar's Ledger: Enable 'Allow access to file URLs' in extension Details to capture local PDFs."
      );
    }
    console.error("Failed to open Scholar's Ledger corner card:", err);
  }
}

async function quickCaptureFromTab(tab, fallbackSelectionText) {
  const targetTab = await resolveValidTab(tab);
  if (!targetTab) return;

  const url = targetTab.url || "";
  let selectedText = (fallbackSelectionText || "").trim();

  if (!isRestrictedUrl(url)) {
    try {
      await ensureContentScript(targetTab.id);
      const results = await chrome.scripting.executeScript({
        target: { tabId: targetTab.id },
        func: () => {
          try {
            return window.getSelection ? window.getSelection().toString().trim() : "";
          } catch {
            return "";
          }
        }
      });
      const domSelection = results?.[0]?.result || "";
      if (domSelection) {
        selectedText = domSelection;
      }
    } catch (err) {
      console.warn("DOM selection lookup skipped (using fallback selection):", err);
    }
  }

  const httpUrl = url.startsWith("http://") || url.startsWith("https://") ? url : "";

  // Fire-and-forget immediately — zero modal, zero reading interruption!
  runBackgroundCapture(targetTab.id, {
    text: selectedText,
    sourceTitle: targetTab.title || "",
    sourceUrl: httpUrl
  });
}

// Context menu clicks
chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId === "quick-capture-evidence") {
    await quickCaptureFromTab(tab, info.selectionText || "");
  } else if (info.menuItemId === "capture-evidence") {
    await openCaptureCardInTab(tab, info.selectionText || "");
  }
});

// Keyboard shortcuts: Alt+Shift+Q (zero-modal quick capture) and Alt+Shift+C (corner card)
chrome.commands.onCommand.addListener(async (command) => {
  if (command === "quick-capture") {
    await quickCaptureFromTab(null, "");
  } else if (command === "capture-selection") {
    await openCaptureCardInTab(null, "");
  }
});

// Runtime messages from content script and popup
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const senderTabId = sender?.tab?.id ?? -1;

  if (message.action === "ENQUEUE_CAPTURE") {
    // Acknowledge immediately so the corner card closes with 0ms wait
    sendResponse({ queued: true });
    runBackgroundCapture(senderTabId, message.payload || {});
    return false;
  }

  if (message.action === "RETRY_CAPTURE") {
    sendResponse({ queued: true });
    runBackgroundCapture(senderTabId, message.payload || {});
    return false;
  }

  if (message.action === "RETRY_ALL_FAILED") {
    (async () => {
      const failed = await getFailedCaptures();
      let okCount = 0;
      for (const item of failed) {
        const res = await runBackgroundCapture(-1, item);
        if (res.success) okCount += 1;
      }
      sendResponse({ success: true, synced: okCount, total: failed.length });
    })();
    return true;
  }

  if (message.action === "DELETE_FAILED_CAPTURE") {
    (async () => {
      await removeFailedCapture(message.id);
      await refreshBadge();
      sendResponse({ success: true });
    })();
    return true;
  }

  return false;
});
