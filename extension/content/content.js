// VeriTrace content script.
// Lives on every page. Its only job is to report the current text selection
// when the popup (or service worker) asks for it.

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message && message.type === "GET_SELECTION") {
    let text = "";
    try {
      const sel = window.getSelection();
      text = sel ? sel.toString().trim() : "";
    } catch (e) {
      text = "";
    }
    sendResponse({ text: text });
  }
  // Return true is not needed because sendResponse is called synchronously,
  // but returning false keeps the message channel from being held open.
  return false;
});
