// backend/routes/verify.js
// Express router implementing the VeriTrace API:
//   POST /verify          -> classify + AI verify + receipt + IPFS pin
//   POST /receipt/verify  -> recompute/verify a proof receipt
//   GET  /history         -> last up to 20 verify responses (newest first)
//
// Mounted at "/api" by server.js, so effective paths are /api/verify etc.
// CommonJS only.

const express = require('express');
const router = express.Router();

// Sibling modules (created by other builders) — exact CONTRACT interfaces.
const { classifyClaim } = require('../ml/classifier');
const { getAdapter } = require('../ai/adapter');
const { createReceipt, verifyReceipt } = require('../proof/receipt');
const { pinReceipt } = require('../proof/ipfs');

// Shared in-memory history store.
const { history, addHistory } = require('../store');

/**
 * Build a de-duplicated union of two string arrays, preserving order
 * (classification signals first, then any new adapter signals).
 */
function unionSignals(a, b) {
  const out = [];
  const seen = new Set();
  for (const arr of [a, b]) {
    if (!Array.isArray(arr)) continue;
    for (const s of arr) {
      if (typeof s !== 'string') continue;
      const key = s.trim();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      out.push(key);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// POST /verify
// ---------------------------------------------------------------------------
router.post('/verify', async (req, res) => {
  try {
    const body = req.body || {};
    const text = typeof body.text === 'string' ? body.text.trim() : '';
    const url = typeof body.url === 'string' ? body.url : '';
    const title = typeof body.title === 'string' ? body.title : '';
    const timestamp =
      typeof body.timestamp === 'string' && body.timestamp.trim()
        ? body.timestamp
        : new Date().toISOString();

    // Validate required field.
    if (!text) {
      return res
        .status(400)
        .json({ error: 'Field "text" is required and must be a non-empty string.' });
    }

    // 1) Lightweight ML classification.
    const classification = classifyClaim(text);
    const category = classification && classification.category ? classification.category : 'general';

    // 2) AI (mock/claude) verification.
    const adapter = getAdapter();
    const ai = await adapter.verifyClaim({ text, url, title, classification });

    // 3) Assemble core result per contract.
    const riskSignals = unionSignals(
      classification ? classification.signals : [],
      ai ? ai.riskSignals : []
    );

    const result = {
      claim: text,
      label: ai.label,
      category, // from classification
      trustScore: ai.trustScore,
      confidence: ai.confidence,
      explanation: ai.explanation,
      sources: Array.isArray(ai.sources) ? ai.sources : [],
      riskSignals,
      suggestedAction: ai.suggestedAction,
    };

    // 4) Create tamper-evident proof receipt.
    const receipt = createReceipt({
      claim: text,
      label: result.label,
      category: result.category,
      trustScore: result.trustScore,
      sources: result.sources,
      timestamp,
    });

    // 5) Pin to IPFS (mock or real); attach cid + mode to the receipt.
    const pin = await pinReceipt(receipt);
    receipt.ipfsCid = pin.cid;
    receipt.ipfsMode = pin.mode;

    result.receipt = receipt;

    // 6) Record in shared history (newest first, cap 20).
    addHistory(result);

    // 7) Respond per contract.
    return res.status(200).json(result);
  } catch (err) {
    console.error('[POST /api/verify] error:', err);
    return res
      .status(500)
      .json({ error: 'Internal error while verifying claim.', detail: String(err && err.message ? err.message : err) });
  }
});

// ---------------------------------------------------------------------------
// POST /receipt/verify
// ---------------------------------------------------------------------------
router.post('/receipt/verify', (req, res) => {
  try {
    const receipt = req.body || {};
    const out = verifyReceipt(receipt);
    // Normalize shape to the contract just in case.
    return res.status(200).json({
      valid: !!(out && out.valid),
      recomputedHash: out && typeof out.recomputedHash === 'string' ? out.recomputedHash : '',
      tamperedFields: out && Array.isArray(out.tamperedFields) ? out.tamperedFields : [],
    });
  } catch (err) {
    console.error('[POST /api/receipt/verify] error:', err);
    return res.status(200).json({
      valid: false,
      recomputedHash: '',
      tamperedFields: [],
    });
  }
});

// ---------------------------------------------------------------------------
// GET /history
// ---------------------------------------------------------------------------
router.get('/history', (req, res) => {
  // history is already newest-first and capped at 20 by the store.
  return res.status(200).json({ items: history.slice(0, 20) });
});

module.exports = router;
