// VeriTrace background service worker (MV3).
// Responsibilities:
//  - Create a "Verify Claim" context menu for text selections.
//  - On click, stash the selected text so the popup can pick it up.
//  - Proxy verify / receipt-verify network calls to the backend.
//  - Read / write the local history store (cap 20).

const API_BASE = "http://localhost:8787";
const HISTORY_KEY = "potHistory";
const PENDING_KEY = "pendingSelection";
const HISTORY_CAP = 20;

// ---- Context menu --------------------------------------------------------

chrome.runtime.onInstalled.addListener(() => {
  // Remove any stale menus first to avoid duplicate-id errors on reload.
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: "pot-verify-claim",
      title: "Verify Claim",
      contexts: ["selection"]
    });
  });
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === "pot-verify-claim" && info.selectionText) {
    const pending = {
      text: info.selectionText.trim(),
      url: tab && tab.url ? tab.url : "",
      title: tab && tab.title ? tab.title : ""
    };
    // Store the selection so the popup can read it the moment it opens.
    chrome.storage.local.set({ [PENDING_KEY]: pending }, () => {
      // Try to open the popup automatically (supported on newer Chrome).
      if (chrome.action && chrome.action.openPopup) {
        chrome.action.openPopup().catch(() => {
          /* User can click the toolbar icon manually if this is blocked. */
        });
      }
    });
  }
});

// ---- Helpers -------------------------------------------------------------

async function callVerify(payload) {
  const res = await fetch(API_BASE + "/api/verify", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  if (!res.ok) {
    throw new Error("Verify request failed with status " + res.status);
  }
  return res.json();
}

async function callReceiptVerify(receipt) {
  const res = await fetch(API_BASE + "/api/receipt/verify", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(receipt)
  });
  if (!res.ok) {
    throw new Error("Receipt verify request failed with status " + res.status);
  }
  return res.json();
}

function getHistory() {
  return new Promise((resolve) => {
    chrome.storage.local.get([HISTORY_KEY], (data) => {
      resolve(Array.isArray(data[HISTORY_KEY]) ? data[HISTORY_KEY] : []);
    });
  });
}

function saveHistoryItem(item) {
  return new Promise((resolve) => {
    chrome.storage.local.get([HISTORY_KEY], (data) => {
      const current = Array.isArray(data[HISTORY_KEY]) ? data[HISTORY_KEY] : [];
      const next = [item, ...current].slice(0, HISTORY_CAP);
      chrome.storage.local.set({ [HISTORY_KEY]: next }, () => resolve(next));
    });
  });
}

// ---- Message handler -----------------------------------------------------
// The popup talks to the backend through here so all network + storage logic
// lives in one place. Each handler responds asynchronously, so we return true.

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || !message.type) return false;

  switch (message.type) {
    case "VERIFY_CLAIM": {
      callVerify(message.payload)
        .then(async (result) => {
          await saveHistoryItem(result);
          sendResponse({ ok: true, result });
        })
        .catch((err) => {
          sendResponse({ ok: false, error: err.message || String(err) });
        });
      return true; // keep channel open for async response
    }

    case "VERIFY_RECEIPT": {
      callReceiptVerify(message.receipt)
        .then((result) => sendResponse({ ok: true, result }))
        .catch((err) =>
          sendResponse({ ok: false, error: err.message || String(err) })
        );
      return true;
    }

    case "GET_HISTORY": {
      getHistory().then((items) => sendResponse({ ok: true, items }));
      return true;
    }

    default:
      return false;
  }
});
