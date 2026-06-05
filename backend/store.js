// backend/store.js
// Shared in-memory store for verification history.
// CommonJS module exporting a single mutable array reference so that the
// server and the router operate on the SAME history array.
//
// History holds the last up to 20 /api/verify responses, newest first.

const HISTORY_CAP = 20;

// The shared array. Exported by reference; callers mutate it in place
// (push/unshift/splice) rather than reassigning it.
const history = [];

/**
 * Add a verify response to the front of the history (newest first) and
 * cap the total length at HISTORY_CAP.
 * @param {object} item - a full /api/verify response object
 */
function addHistory(item) {
  history.unshift(item);
  if (history.length > HISTORY_CAP) {
    history.length = HISTORY_CAP; // truncate any overflow
  }
}

module.exports = { history, addHistory, HISTORY_CAP };
