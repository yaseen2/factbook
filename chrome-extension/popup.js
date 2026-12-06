function showBanner(message, type) {
  const banner = document.getElementById("status-banner");
  banner.textContent = message;
  banner.className = `alert ${type}`;
  banner.style.display = "flex";

  setTimeout(() => {
    banner.style.display = "none";
  }, 4200);
}

document.addEventListener("DOMContentLoaded", () => {
  chrome.storage.local.get(["ledgerUrl", "fb_token", "fb_sa"], (result) => {
    document.getElementById("ledger-url-input").value =
      result.ledgerUrl || "https://factbook-orcin.vercel.app";
    document.getElementById("access-token-input").value = result.fb_token || "";

    const tokenNote = result.fb_token ? "Access token active" : "No access token set";
    const modeNote = result.fb_sa ? "custom client overrides" : "Vercel server defaults";
    showBanner(`${tokenNote} • Using ${modeNote}`, "info");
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
    showBanner("Please enter a valid URL (e.g. https://your-app.vercel.app).", "error");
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
