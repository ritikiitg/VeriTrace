// backend/proof/receipt.js
// Proof-receipt layer: builds a canonical, hashable receipt for a verification
// result and verifies (re-hashes) a receipt to detect tampering.
//
// CommonJS only. Uses Node's built-in 'crypto' module (no external deps).

const crypto = require('crypto');

// The exact set of fields that constitute the canonical receipt payload.
// Keeping this list explicit ensures createReceipt and verifyReceipt agree on
// what gets hashed, and lets verifyReceipt detect missing/extra fields.
const PAYLOAD_FIELDS = ['claim', 'label', 'category', 'trustScore', 'sources', 'timestamp'];

/**
 * Produce a deterministic, canonical JSON string for an object.
 * Object keys are sorted recursively so that logically-equal payloads always
 * serialize to the identical string (and therefore hash identically),
 * regardless of the order keys happened to be inserted.
 */
function canonicalize(value) {
  if (Array.isArray(value)) {
    // Preserve array order (order is semantically meaningful for sources),
    // but canonicalize each element.
    return '[' + value.map(canonicalize).join(',') + ']';
  }
  if (value !== null && typeof value === 'object') {
    const keys = Object.keys(value).sort();
    const parts = keys.map((k) => JSON.stringify(k) + ':' + canonicalize(value[k]));
    return '{' + parts.join(',') + '}';
  }
  // Primitives (string, number, boolean, null) serialize via JSON.stringify.
  return JSON.stringify(value);
}

/**
 * Compute the SHA-256 hex digest of the canonical JSON of a payload object.
 */
function hashPayload(payload) {
  const canonical = canonicalize(payload);
  return crypto.createHash('sha256').update(canonical, 'utf8').digest('hex');
}

/**
 * Build the canonical payload object (only the contract-defined fields).
 */
function buildPayload({ claim, label, category, trustScore, sources, timestamp }) {
  return {
    claim,
    label,
    category,
    trustScore,
    // Normalize sources to a plain [{title,url}] array of plain objects so the
    // canonical form is stable even if callers pass richer source objects.
    sources: Array.isArray(sources)
      ? sources.map((s) => ({ title: s && s.title, url: s && s.url }))
      : [],
    timestamp,
  };
}

/**
 * createReceipt
 * @param {object} input - { claim, label, category, trustScore, sources, timestamp }
 *   timestamp is optional; an ISO string is generated if absent.
 * @returns {object} { receiptId, hash, algo:"SHA-256", timestamp, payload }
 */
function createReceipt(input) {
  const timestamp =
    input && input.timestamp ? input.timestamp : new Date().toISOString();

  const payload = buildPayload({
    claim: input && input.claim,
    label: input && input.label,
    category: input && input.category,
    trustScore: input && input.trustScore,
    sources: input && input.sources,
    timestamp,
  });

  const hash = hashPayload(payload);
  const receiptId = 'VT-' + hash.slice(0, 8);

  return {
    receiptId,
    hash,
    algo: 'SHA-256',
    timestamp,
    payload,
  };
}

/**
 * verifyReceipt
 * Recompute the hash from receipt.payload and compare to receipt.hash.
 * @param {object} receipt - same shape as createReceipt output (plus optional
 *   ipfsCid/ipfsMode added by the IPFS layer, which are NOT part of the hash).
 * @returns {object} { valid, recomputedHash, tamperedFields }
 *   - valid: true only if payload exists and recomputedHash === receipt.hash.
 *   - recomputedHash: the hash recomputed from receipt.payload ('' if no payload).
 *   - tamperedFields: best-effort list of payload field names whose canonical
 *       form differs from a freshly-rebuilt canonical payload. If we cannot
 *       determine specifics, returns [].
 */
function verifyReceipt(receipt) {
  // No receipt or no payload -> cannot verify.
  if (!receipt || typeof receipt !== 'object' || !receipt.payload || typeof receipt.payload !== 'object') {
    return { valid: false, recomputedHash: '', tamperedFields: [] };
  }

  const payload = receipt.payload;
  const recomputedHash = hashPayload(payload);
  const valid = typeof receipt.hash === 'string' && recomputedHash === receipt.hash;

  let tamperedFields = [];

  if (!valid) {
    // Best-effort tamper localization.
    //
    // Rebuild the canonical payload purely from the payload's own declared
    // fields and compare field-by-field against a normalized version. This
    // surfaces structural issues (missing fields, non-normalized sources) and,
    // when the receipt's stored hash disagrees, flags the fields that differ
    // from their normalized canonical representation.
    const normalized = buildPayload({
      claim: payload.claim,
      label: payload.label,
      category: payload.category,
      trustScore: payload.trustScore,
      sources: payload.sources,
      timestamp: payload.timestamp,
    });

    for (const field of PAYLOAD_FIELDS) {
      const present = Object.prototype.hasOwnProperty.call(payload, field);
      if (!present) {
        // A missing canonical field is itself a tamper signal.
        tamperedFields.push(field);
        continue;
      }
      // Compare canonical forms of the stored vs. normalized field value.
      if (canonicalize(payload[field]) !== canonicalize(normalized[field])) {
        tamperedFields.push(field);
      }
    }

    // Also flag any unexpected extra fields injected into the payload.
    for (const key of Object.keys(payload)) {
      if (!PAYLOAD_FIELDS.includes(key)) {
        tamperedFields.push(key);
      }
    }

    // If field-level comparison found nothing specific (e.g. the payload is
    // internally consistent but its stored hash was altered), we cannot
    // attribute the mismatch to a particular field -> return [].
  }

  return { valid, recomputedHash, tamperedFields };
}

module.exports = { createReceipt, verifyReceipt };
