// VeriTrace popup logic.
// Flow:
//   1. On open, get the active tab's text selection (ask the content script;
//      fall back to chrome.storage.local "pendingSelection" set by the
//      context-menu click).
//   2. On "Verify Claim", POST the selection to the backend via the service
//      worker, render the result card, and persist to Recent history.
//   3. "Verify Receipt" re-checks the receipt's integrity against the backend.

const PENDING_KEY = "pendingSelection";

// ---- DOM refs ------------------------------------------------------------
const el = {
  selectionText: document.getElementById("selectionText"),
  verifyBtn: document.getElementById("verifyBtn"),
  status: document.getElementById("status"),
  resultCard: document.getElementById("resultCard"),
  labelBadge: document.getElementById("labelBadge"),
  categoryChip: document.getElementById("categoryChip"),
  trustValue: document.getElementById("trustValue"),
  trustBar: document.getElementById("trustBar"),
  confidenceValue: document.getElementById("confidenceValue"),
  explanation: document.getElementById("explanation"),
  riskWrap: document.getElementById("riskWrap"),
  riskList: document.getElementById("riskList"),
  sourcesWrap: document.getElementById("sourcesWrap"),
  sourcesList: document.getElementById("sourcesList"),
  actionWrap: document.getElementById("actionWrap"),
  suggestedAction: document.getElementById("suggestedAction"),
  receiptId: document.getElementById("receiptId"),
  ipfsCid: document.getElementById("ipfsCid"),
  ipfsMode: document.getElementById("ipfsMode"),
  verifyReceiptBtn: document.getElementById("verifyReceiptBtn"),
  receiptResult: document.getElementById("receiptResult"),
  historyList: document.getElementById("historyList"),
  historyEmpty: document.getElementById("historyEmpty"),
  footerStatus: document.getElementById("footerStatus")
};

// Holds the claim context (text/url/title) and the latest receipt object.
let currentSelection = { text: "", url: "", title: "" };
let currentReceipt = null;

// ---- Messaging helper ----------------------------------------------------
function sendMessage(message) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(message, (response) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      resolve(response);
    });
  });
}

// ---- Status UI -----------------------------------------------------------
function showStatus(text, kind) {
  el.status.hidden = false;
  el.status.textContent = text;
  el.status.className = "pot-status" + (kind ? " pot-status-" + kind : "");
}
function hideStatus() {
  el.status.hidden = true;
}

// ---- Label / score styling helpers --------------------------------------
function labelClass(label) {
  switch ((label || "").toLowerCase()) {
    case "likely true":
      return "label-true";
    case "likely false":
      return "label-false";
    case "scam risk":
      return "label-scam";
    case "misleading":
      return "label-misleading";
    default:
      return "label-unclear";
  }
}
function fillClass(score) {
  if (score >= 67) return "fill-high";
  if (score >= 34) return "fill-mid";
  return "fill-low";
}
function dotColor(label) {
  switch ((label || "").toLowerCase()) {
    case "likely true":
      return "var(--green)";
    case "likely false":
    case "scam risk":
      return "var(--red)";
    case "misleading":
      return "var(--amber)";
    default:
      return "var(--grey)";
  }
}

// ---- Selection ----------------------------------------------------------
async function loadSelection() {
  // 1) Ask the active tab's content script for the live selection.
  try {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    const tab = tabs && tabs[0];
    if (tab && tab.id != null) {
      const resp = await new Promise((resolve) => {
        chrome.tabs.sendMessage(tab.id, { type: "GET_SELECTION" }, (r) => {
          // Swallow "no receiving end" errors (e.g. chrome:// pages).
          void chrome.runtime.lastError;
          resolve(r);
        });
      });
      if (resp && resp.text) {
        setSelection({ text: resp.text, url: tab.url || "", title: tab.title || "" });
        return;
      }
    }
  } catch (e) {
    /* fall through to pending selection */
  }

  // 2) Fall back to a selection stashed by the context menu.
  chrome.storage.local.get([PENDING_KEY], (data) => {
    const pending = data[PENDING_KEY];
    if (pending && pending.text) {
      setSelection(pending);
      // Consume it so it does not stick around for the next open.
      chrome.storage.local.remove(PENDING_KEY);
    } else {
      setSelection({ text: "", url: "", title: "" });
    }
  });
}

function setSelection(sel) {
  currentSelection = {
    text: sel.text || "",
    url: sel.url || "",
    title: sel.title || ""
  };
  if (currentSelection.text) {
    el.selectionText.textContent = currentSelection.text;
    el.selectionText.classList.remove("pot-empty");
    el.verifyBtn.disabled = false;
  } else {
    el.selectionText.textContent =
      "Highlight a claim on the page, then click Verify.";
    el.selectionText.classList.add("pot-empty");
    el.verifyBtn.disabled = true;
  }
}

// ---- Verify --------------------------------------------------------------
async function verifyClaim() {
  if (!currentSelection.text) return;

  el.verifyBtn.disabled = true;
  el.resultCard.hidden = true;
  showStatus("Verifying claim...", "loading");

  const payload = {
    text: currentSelection.text,
    url: currentSelection.url,
    title: currentSelection.title,
    timestamp: new Date().toISOString()
  };

  try {
    const resp = await sendMessage({ type: "VERIFY_CLAIM", payload });
    if (!resp || !resp.ok) {
      throw new Error(resp && resp.error ? resp.error : "Unknown error");
    }
    hideStatus();
    renderResult(resp.result);
    loadHistory();
  } catch (err) {
    showStatus(
      "Could not reach the verification backend. Make sure it is running at localhost:8787 (cd veritrace/backend && npm start).",
      "error"
    );
  } finally {
    el.verifyBtn.disabled = !currentSelection.text;
  }
}

// ---- Render result card --------------------------------------------------
function renderResult(result) {
  // Label badge
  el.labelBadge.textContent = result.label || "Unclear";
  el.labelBadge.className = "pot-badge " + labelClass(result.label);

  // Category chip
  el.categoryChip.textContent = result.category || "general";

  // Trust score + bar
  const trust = clampScore(result.trustScore);
  el.trustValue.textContent = trust;
  el.trustBar.style.width = trust + "%";
  el.trustBar.className = "pot-bar-fill " + fillClass(trust);

  // Confidence
  el.confidenceValue.textContent = clampScore(result.confidence);

  // Explanation
  el.explanation.textContent = result.explanation || "";

  // Risk signals
  renderList(
    el.riskList,
    el.riskWrap,
    Array.isArray(result.riskSignals) ? result.riskSignals : [],
    (sig) => {
      const li = document.createElement("li");
      li.textContent = sig;
      return li;
    }
  );

  // Sources (clickable links)
  renderList(
    el.sourcesList,
    el.sourcesWrap,
    Array.isArray(result.sources) ? result.sources : [],
    (src) => {
      const li = document.createElement("li");
      const a = document.createElement("a");
      a.href = src.url || "#";
      a.textContent = src.title || src.url || "Source";
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      li.appendChild(a);
      return li;
    }
  );

  // Suggested action
  if (result.suggestedAction) {
    el.actionWrap.hidden = false;
    el.suggestedAction.textContent = result.suggestedAction;
  } else {
    el.actionWrap.hidden = true;
  }

  // Receipt
  currentReceipt = result.receipt || null;
  if (currentReceipt) {
    el.receiptId.textContent = currentReceipt.receiptId || "—";
    el.ipfsCid.textContent = currentReceipt.ipfsCid || "—";
    el.ipfsMode.textContent = currentReceipt.ipfsMode || "mock";
    el.verifyReceiptBtn.disabled = false;
  } else {
    el.receiptId.textContent = "—";
    el.ipfsCid.textContent = "—";
    el.verifyReceiptBtn.disabled = true;
  }
  el.receiptResult.hidden = true;

  el.resultCard.hidden = false;
}

function renderList(listEl, wrapEl, items, makeNode) {
  listEl.innerHTML = "";
  if (!items || items.length === 0) {
    wrapEl.hidden = true;
    return;
  }
  items.forEach((item) => listEl.appendChild(makeNode(item)));
  wrapEl.hidden = false;
}

function clampScore(n) {
  const v = Number(n);
  if (!isFinite(v)) return 0;
  return Math.max(0, Math.min(100, Math.round(v)));
}

// ---- Verify receipt ------------------------------------------------------
async function verifyReceipt() {
  if (!currentReceipt) return;
  el.verifyReceiptBtn.disabled = true;
  el.receiptResult.hidden = false;
  el.receiptResult.className = "pot-receipt-result";
  el.receiptResult.textContent = "Checking integrity...";

  try {
    const resp = await sendMessage({
      type: "VERIFY_RECEIPT",
      receipt: currentReceipt
    });
    if (!resp || !resp.ok) {
      throw new Error(resp && resp.error ? resp.error : "Unknown error");
    }
    const r = resp.result;
    if (r.valid) {
      el.receiptResult.className = "pot-receipt-result ok";
      el.receiptResult.textContent =
        "Valid — receipt is authentic and untampered.";
    } else {
      el.receiptResult.className = "pot-receipt-result bad";
      const tampered =
        Array.isArray(r.tamperedFields) && r.tamperedFields.length
          ? " Tampered fields: " + r.tamperedFields.join(", ") + "."
          : "";
      el.receiptResult.textContent =
        "Invalid — hash mismatch, the receipt was altered." + tampered;
    }
  } catch (err) {
    el.receiptResult.className = "pot-receipt-result bad";
    el.receiptResult.textContent =
      "Could not verify receipt (backend unreachable).";
  } finally {
    el.verifyReceiptBtn.disabled = false;
  }
}

// ---- History -------------------------------------------------------------
async function loadHistory() {
  try {
    const resp = await sendMessage({ type: "GET_HISTORY" });
    const items = resp && resp.ok && Array.isArray(resp.items) ? resp.items : [];
    renderHistory(items);
  } catch (e) {
    renderHistory([]);
  }
}

function renderHistory(items) {
  el.historyList.innerHTML = "";
  if (!items || items.length === 0) {
    el.historyEmpty.hidden = false;
    return;
  }
  el.historyEmpty.hidden = true;

  items.forEach((item) => {
    const li = document.createElement("li");
    li.className = "pot-history-item";

    const dot = document.createElement("span");
    dot.className = "pot-history-dot";
    dot.style.background = dotColor(item.label);

    const claim = document.createElement("span");
    claim.className = "pot-history-claim";
    claim.textContent = item.claim || "(no text)";
    claim.title = item.claim || "";

    const label = document.createElement("span");
    label.className = "pot-history-label";
    label.textContent = item.label || "Unclear";

    li.appendChild(dot);
    li.appendChild(claim);
    li.appendChild(label);

    // Clicking a past item re-renders its full card.
    li.addEventListener("click", () => {
      renderResult(item);
      el.resultCard.scrollIntoView({ behavior: "smooth", block: "start" });
    });

    el.historyList.appendChild(li);
  });
}

// ---- Init ----------------------------------------------------------------
el.verifyBtn.addEventListener("click", verifyClaim);
el.verifyReceiptBtn.addEventListener("click", verifyReceipt);

loadSelection();
loadHistory();
