// backend/proof/ipfs.js
// IPFS pinning layer for proof receipts.
//
// MOCK mode (default): computes a REAL, correctly-encoded CIDv1 fully offline
//   from JSON.stringify(receipt):
//     - sha2-256 multihash:  0x12 (sha2-256 code) 0x20 (32-byte length) + digest
//     - codec:               0x55 (raw)
//     - CID version:         0x01 (CIDv1)
//     - multibase:           base32 (RFC 4648, lower-case, no padding) prefix 'b'
//   The encoded bytes are: <version=0x01> <codec=0x55> <multihash...>
//   then base32-encoded and prefixed with multibase code 'b'.
//
// REAL mode: if IPFS_MODE === "real" and PINATA_JWT is set, POST the receipt
//   JSON to Pinata's pinJSONToIPFS and return the returned CID. On any error,
//   console.warn and fall back to the offline mock CID.
//
// CommonJS only. No external dependencies; base32 implemented inline.

const crypto = require('crypto');

// RFC 4648 base32 alphabet, lower-cased (IPFS multibase 'b' uses lower-case).
const BASE32_ALPHABET = 'abcdefghijklmnopqrstuvwxyz234567';

/**
 * Encode a Buffer/Uint8Array to RFC 4648 base32, lower-case, WITHOUT padding.
 * Implemented inline (no deps) per spec.
 */
function base32EncodeNoPad(bytes) {
  let output = '';
  let bits = 0; // accumulator of bits not yet emitted
  let value = 0; // the bit buffer

  for (let i = 0; i < bytes.length; i++) {
    // Shift in the next 8 bits.
    value = (value << 8) | bytes[i];
    bits += 8;

    // Emit as many 5-bit groups as are available.
    while (bits >= 5) {
      bits -= 5;
      const index = (value >>> bits) & 0x1f;
      output += BASE32_ALPHABET[index];
    }
  }

  // Flush any remaining bits (left-aligned into a final 5-bit group).
  if (bits > 0) {
    const index = (value << (5 - bits)) & 0x1f;
    output += BASE32_ALPHABET[index];
  }

  return output;
}

/**
 * Compute a real CIDv1 (raw codec, sha2-256 multihash, base32 multibase) from
 * an arbitrary string of content, fully offline.
 * @param {string} content - the bytes to address (UTF-8 encoded).
 * @returns {string} CIDv1 string, e.g. "bafkrei...".
 */
function computeCidV1(content) {
  // 1) sha2-256 digest of the content.
  const digest = crypto.createHash('sha256').update(content, 'utf8').digest(); // 32 bytes

  // 2) Multihash = <hash-fn-code=0x12 (sha2-256)> <length=0x20 (32)> <digest>.
  const multihash = Buffer.concat([Buffer.from([0x12, 0x20]), digest]);

  // 3) CIDv1 bytes = <version=0x01> <codec=0x55 (raw)> <multihash>.
  const cidBytes = Buffer.concat([Buffer.from([0x01, 0x55]), multihash]);

  // 4) Multibase base32 lower-case, no padding, with 'b' prefix.
  return 'b' + base32EncodeNoPad(cidBytes);
}

/**
 * Compute the offline mock CID for a receipt.
 */
function mockCid(receipt) {
  return computeCidV1(JSON.stringify(receipt));
}

/**
 * pinReceipt
 * @param {object} receipt - the proof receipt object to pin.
 * @returns {Promise<{cid:string, mode:"mock"|"real"}>}
 */
async function pinReceipt(receipt) {
  const mode = process.env.IPFS_MODE === 'real' ? 'real' : 'mock';

  if (mode === 'real' && process.env.PINATA_JWT) {
    try {
      // Pinata pinJSONToIPFS endpoint. Uses global fetch (Node 18+).
      const res = await fetch('https://api.pinata.cloud/pinning/pinJSONToIPFS', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + process.env.PINATA_JWT,
        },
        body: JSON.stringify({
          pinataContent: receipt,
          pinataMetadata: { name: receipt && receipt.receiptId ? receipt.receiptId : 'veritrace-receipt' },
        }),
      });

      if (!res.ok) {
        throw new Error('Pinata responded with status ' + res.status);
      }

      const data = await res.json();
      const cid = data && (data.IpfsHash || data.cid);
      if (!cid) {
        throw new Error('Pinata response missing IpfsHash');
      }

      return { cid, mode: 'real' };
    } catch (err) {
      console.warn('[ipfs] real pin failed, falling back to mock CID:', err && err.message ? err.message : err);
      return { cid: mockCid(receipt), mode: 'mock' };
    }
  }

  // Default / mock path: fully offline, correctly-encoded CIDv1.
  return { cid: mockCid(receipt), mode: 'mock' };
}

module.exports = { pinReceipt };
