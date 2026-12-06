function showBanner(message, type) {
  const banner = document.getElementById("status-banner");
  banner.textContent = message;
  banner.className = `alert ${type}`;
  banner.style.display = "flex";

  setTimeout(() => {
    banner.style.display = "none";
  }, 4200);
}

function renderFailedQueue(failedList) {
  const box = document.getElementById("failed-queue-box");
  const titleEl = document.getElementById("failed-queue-title");
  const listEl = document.getElementById("failed-queue-list");

  listEl.textContent = "";

  if (!Array.isArray(failedList) || failedList.length === 0) {
    box.style.display = "none";
    return;
  }

  box.style.display = "flex";
  titleEl.textContent = `Failed Captures (${failedList.length})`;

  for (const item of failedList) {
    const row = document.createElement("div");
    row.className = "failed-item";

    const snippet = document.createElement("div");
    snippet.className = "failed-snippet";
    const cleanText = (item.text || "").replace(/\s+/g, " ").trim();
    snippet.textContent = cleanText.length > 90 ? `${cleanText.slice(0, 90)}…` : cleanText;

    const err = document.createElement("div");
    err.className = "failed-err";
    err.textContent = item.error || "Sync failed";

    const actions = document.createElement("div");
    actions.className = "failed-item-actions";

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "btn-mini btn-mini-del";
    delBtn.textContent = "Delete";
    delBtn.addEventListener("click", () => {
      chrome.runtime.sendMessage({ action: "DELETE_FAILED_CAPTURE", id: item.id }, () => {
        loadFailedQueue();
      });
    });

    const retryBtn = document.createElement("button");
    retryBtn.type = "button";
    retryBtn.className = "btn-mini btn-mini-retry";
    retryBtn.textContent = "Retry";
    retryBtn.addEventListener("click", () => {
      retryBtn.disabled = true;
      retryBtn.textContent = "Syncing…";
      chrome.runtime.sendMessage({ action: "RETRY_CAPTURE", payload: item }, () => {
        showBanner("Retrying capture in background…", "info");
        setTimeout(loadFailedQueue, 900);
      });
    });

    actions.appendChild(delBtn);
    actions.appendChild(retryBtn);

    row.appendChild(snippet);
    row.appendChild(err);
    row.appendChild(actions);
    listEl.appendChild(row);
  }
}

function loadFailedQueue() {
  chrome.storage.local.get(["failedCaptures"], (res) => {
    renderFailedQueue(res.failedCaptures || []);
  });
}

document.addEventListener("DOMContentLoaded", () => {
  chrome.storage.local.get(["ledgerUrl", "fb_token", "fb_sa", "failedCaptures"], (result) => {
    document.getElementById("ledger-url-input").value =
      result.ledgerUrl || "https://factbook-orcin.vercel.app";
    document.getElementById("access-token-input").value = result.fb_token || "";

    renderFailedQueue(result.failedCaptures || []);

    const tokenNote = result.fb_token ? "Access token active" : "No access token set";
    const modeNote = result.fb_sa ? "custom client overrides" : "Vercel server defaults";
    showBanner(`${tokenNote} • Using ${modeNote}`, "info");
  });
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.failedCaptures) {
    renderFailedQueue(changes.failedCaptures.newValue || []);
  }
});

document.getElementById("retry-all-btn").addEventListener("click", () => {
  const btn = document.getElementById("retry-all-btn");
  btn.disabled = true;
  btn.textContent = "Retrying…";
  chrome.runtime.sendMessage({ action: "RETRY_ALL_FAILED" }, (res) => {
    btn.disabled = false;
    btn.textContent = "Retry All";
    loadFailedQueue();
    if (res && res.success) {
      showBanner(`Synced ${res.synced}/${res.total} failed capture(s)!`, "success");
    }
  });
});

document.getElementById("save-config-btn").addEventListener("click", () => {
  const urlInput = document.getElementById("ledger-url-input").value.trim();
  const tokenInput = document.getElementById("access-token-input").value.trim();

  if (!urlInput) {
    showBanner("Domain URL cannot be empty.", "error");
    return;
  }

  try {
    new URL(urlInput);
  } catch {
    showBanner("Please enter a valid URL (e.g. https://factbook-orcin.vercel.app).", "error");
    return;
  }

  chrome.storage.local.set(
    {
      ledgerUrl: urlInput.replace(/\/$/, ""),
      fb_token: tokenInput
    },
    () => {
      showBanner("Connection config & token saved!", "success");
    }
  );
});

document.getElementById("sync-credentials-btn").addEventListener("click", () => {
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    const activeTab = tabs[0];
    if (!activeTab || typeof activeTab.id !== "number" || activeTab.id < 0) {
      showBanner("No active browser tab found.", "error");
      return;
    }

    chrome.scripting.executeScript(
      {
        target: { tabId: activeTab.id },
        func: () => ({
          origin: window.location.origin,
          fb_token: localStorage.getItem("fb_token"),
          fb_keys: localStorage.getItem("fb_keys"),
          fb_doc_id: localStorage.getItem("fb_doc_id"),
          fb_sa: localStorage.getItem("fb_sa"),
          fb_prompt: localStorage.getItem("fb_prompt"),
          fb_model: localStorage.getItem("fb_model")
        })
      },
      (results) => {
        if (chrome.runtime.lastError || !results || !results[0]) {
          showBanner("Sync failed. Open your Scholar's Ledger Settings tab first.", "error");
          return;
        }

        const data = results[0].result;
        if (
          data &&
          (data.fb_token || data.fb_keys || data.fb_doc_id || data.fb_sa || data.fb_model)
        ) {
          chrome.storage.local.set(
            {
              ledgerUrl: data.origin,
              fb_token: data.fb_token || "",
              fb_keys: data.fb_keys || "",
              fb_doc_id: data.fb_doc_id || "",
              fb_sa: data.fb_sa || "",
              fb_prompt: data.fb_prompt || "",
              fb_model: data.fb_model || "gemini-3.5-flash"
            },
            () => {
              document.getElementById("ledger-url-input").value = data.origin;
              document.getElementById("access-token-input").value = data.fb_token || "";
              showBanner("Synced domain, token & settings successfully!", "success");
            }
          );
        } else {
          showBanner("No saved settings found on this tab. Save your config on Settings first.", "error");
        }
      }
    );
  });
});

document.getElementById("clear-credentials-btn").addEventListener("click", () => {
  chrome.storage.local.remove(["fb_keys", "fb_doc_id", "fb_sa", "fb_prompt", "fb_model"], () => {
    showBanner("Cleared client overrides! Using Vercel server defaults (Access Token kept).", "success");
  });
});
