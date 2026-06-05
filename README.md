# VeriTrace

**Highlight any claim in your browser, get an explainable AI + ML verdict in seconds, and
walk away with a cryptographic, IPFS-addressed receipt that proves the verdict was never
tampered with.**

VeriTrace is a Chrome (Manifest V3) extension backed by a tiny Node.js/Express service.
It runs **fully offline by default** — no API keys required — using a dependency-free ML
classifier and a deterministic mock AI adapter, plus a real (offline-computable) IPFS CIDv1
and SHA-256 proof receipts. Real Claude and real IPFS (Pinata) pinning can be switched on
with environment variables.

---

## What it does

1. You **highlight a claim** on any web page.
2. The extension sends it to the backend, which:
   - **classifies** the claim (category + risk score) with a custom TF-IDF + cosine ML model,
   - **verifies** it with an AI adapter (mock or Claude) → label, trust score, confidence,
     explanation, sources, risk signals, suggested action,
   - **hashes** a canonical payload with SHA-256 and mints a **receipt** (`VT-xxxxxxxx`),
   - **content-addresses** the receipt with a real **CIDv1** (and optionally pins to IPFS).
3. The popup renders a color-coded verdict card and lets you **re-verify the receipt**
   to prove integrity.

---

## Architecture

```
veritrace/
├── backend/                      Node.js + Express API (CommonJS only) — listens on :8787
│   ├── server.js                 App bootstrap: cors, json, mounts router at /api, history
│   ├── store.js                  Shared in-memory history array (cap 20)
│   ├── package.json              express + cors; scripts: start / dev
│   ├── routes/
│   │   └── verify.js             POST /verify, POST /receipt/verify, GET /history
│   ├── ml/
│   │   ├── seedData.js           Labeled example claims per category
│   │   └── classifier.js         TF-IDF + cosine similarity classifier (no deps)
│   ├── ai/
│   │   ├── adapter.js            Picks mock vs claude from AI_PROVIDER
│   │   ├── mockAdapter.js        Deterministic offline verdicts
│   │   └── claudeAdapter.js      Real Anthropic call via fetch (falls back to mock)
│   └── proof/
│       ├── receipt.js            createReceipt / verifyReceipt (SHA-256)
│       └── ipfs.js               pinReceipt — offline CIDv1 (mock) or Pinata (real)
│
├── extension/                    Chrome MV3 extension (vanilla HTML/CSS/JS, no build step)
│   ├── manifest.json
│   ├── background/service-worker.js   context menu + verify/history messaging
│   ├── content/content.js             reports the current text selection
│   └── popup/                          popup.html + popup.css + popup.js (verdict UI)
│
├── demo/
│   └── demo-claims.html          Standalone page of highlightable demo claims
│
├── docs/
│   └── DEMO_SCRIPT.md            Presentation walkthrough + 9-domain coverage map
│
└── README.md                     (this file)
```

**Request flow (POST /api/verify):**

```
text ─▶ classifyClaim() ─▶ getAdapter().verifyClaim() ─▶ assemble result
     ─▶ createReceipt() ─▶ pinReceipt() (sets ipfsCid/ipfsMode)
     ─▶ push to shared history (cap 20) ─▶ JSON response
```

---

## Setup

### 1. Start the backend

```
cd veritrace/backend
npm install
npm start
```

You should see: `VeriTrace backend listening on http://localhost:8787`.
(`npm run dev` does the same thing.) The backend works with **no API keys** out of the box.

### 2. Load the extension (Chrome / Edge, Manifest V3)

1. Open `chrome://extensions`.
2. Turn on **Developer mode** (top-right toggle).
3. Click **Load unpacked**.
4. Select the `veritrace/extension/` folder.
5. (Optional) Pin the **VeriTrace** icon to the toolbar.

### 3. Open the demo page

Open `veritrace/demo/demo-claims.html` in the browser (double-click the file or drag
it into a tab). Highlight any claim → click the extension → press **Verify Claim**.

---

## Switching from mock AI to real Claude

The backend defaults to a deterministic **mock** AI adapter so the demo needs no secrets.
To use the real Anthropic API instead, set two environment variables before `npm start`:

| Variable | Value |
|----------|-------|
| `AI_PROVIDER` | `claude` |
| `ANTHROPIC_API_KEY` | your Anthropic API key (`sk-ant-...`) |

```powershell
# Windows PowerShell
$env:AI_PROVIDER = "claude"
$env:ANTHROPIC_API_KEY = "sk-ant-..."
npm start
```

```bash
# macOS / Linux
AI_PROVIDER=claude ANTHROPIC_API_KEY=sk-ant-... npm start
```

The Claude adapter calls `https://api.anthropic.com/v1/messages` (model `claude-opus-4-8`)
with `anthropic-version: 2023-06-01` and expects JSON-only output matching the adapter
return shape. **If the key is missing or the call fails, it logs a warning and falls back to
the mock adapter** — the demo never breaks.

---

## IPFS: mock vs real

Every receipt is content-addressed with a real, spec-compliant **CIDv1** (raw codec `0x55`,
SHA2-256 multihash, multibase base32 with a `b` prefix). This is computed **fully offline**,
so the demo shows a genuine CID with no network or account.

| Variable | Value | Behavior |
|----------|-------|----------|
| `IPFS_MODE` | `mock` (default) | CIDv1 computed locally from the receipt JSON. No network. |
| `IPFS_MODE` | `real` | Pins the receipt JSON to **Pinata** (`pinJSONToIPFS`) and returns its CID. |
| `PINATA_JWT` | your Pinata JWT | Required only when `IPFS_MODE=real`. |

```bash
IPFS_MODE=real PINATA_JWT=eyJ... npm start
```

If `real` mode fails (no JWT, network error, etc.), it logs a warning and falls back to the
offline mock CID. The response always reports which mode produced the CID via
`receipt.ipfsMode` (`"mock"` | `"real"`).

---

## Proof-receipt verification (how the "proof" works)

When a claim is verified, the backend builds a **canonical payload** from the verdict
(`claim`, `label`, `category`, `trustScore`, `sources`, `timestamp`) and hashes the
**sorted-key JSON** of that payload with **SHA-256**. The receipt embeds:

- `receiptId` — `"VT-"` + the first 8 hex chars of the hash,
- `hash` — the full SHA-256 hex digest,
- `algo` — `"SHA-256"`,
- `timestamp`, `payload`, plus the IPFS `ipfsCid` / `ipfsMode`.

To **prove a verdict wasn't altered**, the popup's **Verify Receipt** button POSTs the
receipt to `POST /api/receipt/verify`. The backend **recomputes** the hash from
`receipt.payload` and compares:

```json
{ "valid": true, "recomputedHash": "…", "tamperedFields": [] }
```

If any field in the payload was changed (e.g. flipping `Scam Risk` → `Likely True`), the
recomputed hash no longer matches the embedded hash, `valid` becomes `false`, and the
differing fields are reported in `tamperedFields`. Because the CIDv1 is derived from the
same content, the proof is portable and re-checkable by anyone, offline.

---

## API summary (backend on `http://localhost:8787`)

| Method & path | Purpose |
|---------------|---------|
| `POST /api/verify` | Classify + verify a claim; returns the verdict and a proof receipt. |
| `POST /api/receipt/verify` | Recompute and compare a receipt's hash; reports tampering. |
| `GET /api/history` | Last 20 verify responses, newest first. |

All routes send permissive CORS headers so the extension can call them.

---

## 9-Domain Coverage

| # | Domain | How VeriTrace delivers it |
|---|--------|--------------------------------|
| 1 | **AI** | AI adapter (mock or Claude `claude-opus-4-8`) produces label, explanation, sources, suggested action. |
| 2 | **ML** | Dependency-free TF-IDF + cosine-similarity classifier assigns category + risk score (`backend/ml/`). |
| 3 | **Web3 / Blockchain** | Real CIDv1 content addressing + optional IPFS pinning — decentralized, content-addressed proof. |
| 4 | **Cybersecurity** | SHA-256 canonical-payload hashing + receipt tamper verification. |
| 5 | **FinTech** | Scam/finance detection — guaranteed-returns crypto claim flagged as Scam Risk. |
| 6 | **Healthcare** | Medical-claim verification — lemon-water/diabetes "cure" flagged as misleading. |
| 7 | **Sustainability / Climate** | Greenwashing detection — "100% carbon neutral, no proof" flagged as Unclear. |
| 8 | **Productivity / DevTools** | One-click in-browser verification via the extension; no context switching. |
| 9 | **Smart Automation** | Right-click "Verify Claim" + the automatic classify → verify → hash → pin → persist pipeline. |

See [`docs/DEMO_SCRIPT.md`](docs/DEMO_SCRIPT.md) for the live walkthrough.

---

## Adding icons (optional)

The extension intentionally ships **without icon files** to avoid binary assets, so it loads
cleanly as-is. To add custom icons:

1. Create PNGs at `extension/icons/icon16.png`, `icon32.png`, `icon48.png`, `icon128.png`.
2. Add the icon fields to `extension/manifest.json`:
   ```json
   "icons": {
     "16": "icons/icon16.png",
     "32": "icons/icon32.png",
     "48": "icons/icon48.png",
     "128": "icons/icon128.png"
   },
   "action": {
     "default_popup": "popup/popup.html",
     "default_icon": {
       "16": "icons/icon16.png",
       "32": "icons/icon32.png",
       "48": "icons/icon48.png",
       "128": "icons/icon128.png"
     }
   }
   ```
3. Reload the extension at `chrome://extensions`.

---

## Tech notes

- **Backend is CommonJS only** (`require` / `module.exports`) — no ESM, no `"type":"module"`.
- **Extension is vanilla** HTML/CSS/JS, Manifest V3 — no build step, no framework, no TypeScript.
- Backend dependencies: `express`, `cors` only. Everything else (ML, hashing, CIDv1, base32)
  is implemented in plain JS / Node's built-in `crypto`.
