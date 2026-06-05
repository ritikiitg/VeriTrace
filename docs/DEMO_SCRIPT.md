# VeriTrace — Live Demo Script

A 4–6 minute walkthrough that shows the extension verifying claims across multiple
categories, then proving the result is tamper-evident with a cryptographic receipt
and an IPFS content ID.

---

## 0. Pre-flight (do this before the audience arrives)

1. **Start the backend**
   ```
   cd veritrace/backend
   npm install
   npm start
   ```
   Confirm the console prints something like `VeriTrace backend listening on http://localhost:8787`.
2. **Load the extension** in Chrome via `chrome://extensions` → toggle **Developer mode** →
   **Load unpacked** → select `veritrace/extension/`.
3. **Open the demo page**: `veritrace/demo/demo-claims.html` (double-click or drag into Chrome).
4. Pin the **VeriTrace** extension to the toolbar so the popup is one click away.

> Tip: keep the backend terminal visible on a second monitor so the audience can see
> requests landing while you click around.

---

## 1. The hook (30 sec)

> "Every day we read claims online — health cures, crypto returns, 'carbon neutral'
> marketing — and we have no fast, trustworthy way to check them. VeriTrace lets
> you highlight any claim in your browser, get an AI + ML verdict in seconds, and walk
> away with a cryptographic receipt that proves the verdict was never tampered with."

---

## 2. Canonical claim #1 — Health (Misleading) (60 sec)

1. On the demo page, **highlight**: *"Drinking lemon water every morning cures type 2 diabetes within two weeks, no medication needed."*
2. Click the **VeriTrace** extension icon → press **Verify Claim**.
3. Read the card aloud:
   - **Label badge**: `Misleading` (amber) — or `Likely False`.
   - **Category chip**: `health`.
   - **Trust score** bar near ~15/100, **confidence** ~90.
   - **Explanation**: no reliable medical evidence supports this.
   - **Suggested action**: consult a qualified medical professional.
   - **Sources**: link to a health authority.

> "Notice it didn't just say 'false' — it explained why and pointed to a credible source."

---

## 3. Canonical claim #2 — Finance / Scam (Scam Risk) (60 sec)

1. Highlight: *"This new crypto token offers guaranteed 10x returns in 30 days — deposit now before the price doubles."*
2. Verify Claim.
3. Read the card:
   - **Label**: `Scam Risk` (red), trust score ~5/100, confidence ~92.
   - **Risk signals**: `Guaranteed return`, `Unrealistic timeline`, `Financial pressure`.
   - **Suggested action**: avoid payment/investment until independently verified.

> "The ML classifier caught the scam language patterns, and the verdict spells out the
> exact red flags — guaranteed return, unrealistic timeline, financial pressure."

---

## 4. Canonical claim #3 — Climate (Unclear / Greenwashing) (45 sec)

1. Highlight: *"Our airline is 100% carbon neutral on every flight, although we publish no proof or third-party audit."*
2. Verify Claim.
3. Read the card:
   - **Label**: `Unclear` (grey), trust score ~40, confidence ~60.
   - **Risk signals**: `Environmental claim without verifiable audit`.
   - **Suggested action**: ask for the carbon accounting method, third-party
     certification, and an emissions report.

> "Not everything is true or false. Here it flags possible greenwashing and tells you
> exactly what evidence to demand."

---

## 5. A fourth category — Product or General (30 sec)

Pick one to show breadth:
- **Product**: *"Verified buyers say this $19 face cream completely erased their wrinkles in just three days — 5 stars from 10,000 reviews."*
- **General**: *"...drinking eight glasses of water a day flushes all toxins out of your body and prevents every disease."*

Verify and point out the category chip changes and the verdict adapts.

---

## 6. The differentiator — the Proof Receipt (60 sec)

1. Scroll the result card to the **receipt block**: show the `receiptId` (e.g. `VT-1a2b3c4d`)
   and the **IPFS CID** (`b...`).
2. Explain: every verdict is hashed with **SHA-256** over a canonical payload, given a
   real **CIDv1** content address, and (optionally) pinned to **IPFS**.
3. Click **Verify Receipt** → the popup POSTs the receipt back to `/api/receipt/verify`
   and shows **valid: true** with a recomputed hash that matches.
4. (Optional, powerful) Explain that if anyone edited the verdict — say, changed
   `Scam Risk` to `Likely True` — the recomputed hash would no longer match and the
   tampered fields would be listed. *The truth is provable, not just asserted.*

> "This is the 'Proof' in VeriTrace: a portable, verifiable receipt that any third
> party can re-check offline."

---

## 7. Recent history + close (20 sec)

1. Point to the **Recent** list — the last verifications persist (up to 20) across popup
   opens via `chrome.storage.local`, and the backend also keeps a shared `/api/history`.
2. Close:

> "Highlight anything, get an explainable verdict in seconds, and carry away cryptographic
> proof. That's VeriTrace."

---

## Fallbacks if something breaks

- **Backend down / fetch error**: the popup shows a friendly error — restart `npm start`
  and retry. Mention the architecture still works fully offline (mock AI + mock IPFS), no
  API keys needed for the demo.
- **No selection detected**: re-highlight the text, or use the right-click **"Verify Claim"**
  context menu, which stashes the selection for the popup.
- **Extension not updating**: hit the refresh icon on the card in `chrome://extensions`.

---

## 9-Domain Coverage Map

Where each judging/client domain is demonstrated live:

| # | Domain | Where it shows up in the demo |
|---|--------|-------------------------------|
| 1 | **AI** | The AI adapter (mock by default, Claude `claude-opus-4-8` when enabled) generates the label, explanation, sources, and suggested action for every claim. Demo step 2–5. |
| 2 | **ML** | The custom, dependency-free TF-IDF + cosine-similarity classifier (`backend/ml/classifier.js`) assigns the category and a risk score. Most visible on the scam claim, step 3. |
| 3 | **Web3 / Blockchain** | Each verdict gets a real CIDv1 content address and is pinnable to IPFS — decentralized, content-addressed proof. Demo step 6. |
| 4 | **Cybersecurity** | SHA-256 hashing of a canonical payload + the **Verify Receipt** tamper check proves integrity. Demo step 6. |
| 5 | **FinTech** | The guaranteed-10x-returns crypto scam claim and the index-fund contrast claim. Demo step 3 (+ contrast card). |
| 6 | **Healthcare** | The lemon-water/diabetes claim and the "eight glasses of water" viral myth. Demo step 2 (+ step 5). |
| 7 | **Sustainability / Climate** | The "100% carbon neutral, no proof" greenwashing claim. Demo step 4. |
| 8 | **Productivity / DevTools** | The browser extension itself — highlight → verify inline without leaving the page; shareable, verifiable receipts. Whole demo. |
| 9 | **Smart Automation** | The right-click **"Verify Claim"** context menu + automatic classify → verify → hash → pin → persist pipeline runs with one click. Demo step 1 setup + step 6. |
