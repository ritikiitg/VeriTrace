// backend/ai/geminiAdapter.js
// Real Google Gemini adapter (no SDK — uses global fetch). Same signature as the
// mock adapter. Builds a strict JSON-only verification prompt, calls the Gemini
// generateContent API, parses the JSON, and returns it. On ANY failure it
// console.warns and delegates to mockAdapter.verifyClaim so the demo never breaks.
//
// Env:
//   GEMINI_API_KEY (or GOOGLE_API_KEY) — required for live calls.
//   GEMINI_MODEL   — optional, defaults to "gemini-2.0-flash".
//
// Contract:
//   verifyClaim({ text, url, title, classification })
//     -> Promise<{ label, trustScore, confidence, explanation,
//                  sources:[{title,url}], riskSignals:string[], suggestedAction }>

'use strict';

const mockAdapter = require('./mockAdapter');

const PLACEHOLDER = 'PASTE_YOUR_GEMINI_API_KEY_HERE';
const DEFAULT_MODEL = 'gemini-2.5-flash';

// Returns a usable Gemini key, or '' if none/placeholder.
function getKey() {
  const k = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '';
  return k && k.trim() && k.trim() !== PLACEHOLDER ? k.trim() : '';
}

// Build the verification prompt. Instructs the model to return ONLY a JSON object
// matching the adapter return shape.
function buildPrompt({ text, url, title, classification }) {
  const cls = classification || {};
  return [
    'You are a fact-verification engine for the VeriTrace browser tool.',
    'Assess the following claim for truthfulness and risk. Use your own world',
    'knowledge to decide if it is true, false, misleading, a scam, or unclear.',
    '',
    `CLAIM: ${JSON.stringify(text || '')}`,
    `PAGE_URL: ${JSON.stringify(url || '')}`,
    `PAGE_TITLE: ${JSON.stringify(title || '')}`,
    `CLASSIFIER_HINT: ${JSON.stringify({
      category: cls.category || 'general',
      riskScore: typeof cls.riskScore === 'number' ? cls.riskScore : null,
      signals: Array.isArray(cls.signals) ? cls.signals : []
    })}`,
    '',
    'Respond with ONLY a single valid JSON object (no markdown, no code fences,',
    'no commentary) using EXACTLY this shape and these key names:',
    '{',
    '  "label": "Likely True" | "Likely False" | "Misleading" | "Scam Risk" | "Unclear",',
    '  "trustScore": <integer 0-100>,',
    '  "confidence": <integer 0-100>,',
    '  "explanation": <concise string>,',
    '  "sources": [ { "title": <string>, "url": <string> } ],',
    '  "riskSignals": [ <string>, ... ],',
    '  "suggestedAction": <string>',
    '}',
    'Rules: a well-known true fact gets "Likely True" with a high trustScore.',
    'A false statement gets "Likely False" with a low trustScore. Include 1-3',
    'plausible, reputable sources. Lower trustScore for higher risk.'
  ].join('\n');
}

// Extract the first balanced JSON object from a text blob (handles prose/fences).
function extractJson(raw) {
  if (!raw) return null;
  let s = String(raw).trim();

  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) s = fence[1].trim();

  try {
    return JSON.parse(s);
  } catch (_) { /* fall through to brace-scan */ }

  const start = s.indexOf('{');
  if (start === -1) return null;
  let depth = 0;
  for (let i = start; i < s.length; i++) {
    const ch = s[i];
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) {
        try { return JSON.parse(s.slice(start, i + 1)); } catch (_) { return null; }
      }
    }
  }
  return null;
}

// Normalize/validate the parsed object into the contract shape.
function normalize(obj) {
  if (!obj || typeof obj !== 'object') return null;

  const clamp = (n, d) => {
    const v = Number(n);
    if (!Number.isFinite(v)) return d;
    return Math.max(0, Math.min(100, Math.round(v)));
  };

  const allowedLabels = ['Likely True', 'Likely False', 'Misleading', 'Scam Risk', 'Unclear'];
  const label = allowedLabels.includes(obj.label) ? obj.label : 'Unclear';

  let sources = [];
  if (Array.isArray(obj.sources)) {
    sources = obj.sources
      .filter((s) => s && (s.title || s.url))
      .map((s) => ({ title: String(s.title || s.url), url: String(s.url || '') }))
      .slice(0, 3);
  }

  const riskSignals = Array.isArray(obj.riskSignals)
    ? obj.riskSignals.map((x) => String(x)).filter(Boolean)
    : [];

  return {
    label,
    trustScore: clamp(obj.trustScore, 50),
    confidence: clamp(obj.confidence, 60),
    explanation: String(obj.explanation || 'No explanation provided.'),
    sources,
    riskSignals,
    suggestedAction: String(obj.suggestedAction || 'Verify with reputable independent sources before sharing.')
  };
}

// ---------------------------------------------------------------------------
// verifyClaim: real Gemini call with graceful fallback to mock.
// ---------------------------------------------------------------------------
async function verifyClaim({ text, url, title, classification } = {}) {
  const apiKey = getKey();

  if (!apiKey) {
    console.warn('[geminiAdapter] GEMINI_API_KEY not set; falling back to mock adapter.');
    return mockAdapter.verifyClaim({ text, url, title, classification });
  }

  const model = (process.env.GEMINI_MODEL || DEFAULT_MODEL).trim();
  const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

  try {
    const prompt = buildPrompt({ text, url, title, classification });

    const res = await fetch(apiUrl, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-goog-api-key': apiKey
      },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.2,
          maxOutputTokens: 1024,
          responseMimeType: 'application/json'
        }
      })
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new Error(`Gemini API ${res.status}: ${errBody.slice(0, 400)}`);
    }

    const data = await res.json();

    // generateContent returns { candidates: [ { content: { parts: [ {text} ] } } ] }.
    const cand = Array.isArray(data.candidates) ? data.candidates[0] : null;
    const parts = cand && cand.content && Array.isArray(cand.content.parts) ? cand.content.parts : [];
    const raw = parts.map((p) => (p && typeof p.text === 'string' ? p.text : '')).join('\n');

    const normalized = normalize(extractJson(raw));
    if (!normalized) {
      throw new Error('Could not parse a valid JSON verification object from Gemini response.');
    }

    return normalized;
  } catch (err) {
    console.warn('[geminiAdapter] Gemini call failed; falling back to mock adapter:', err.message);
    return mockAdapter.verifyClaim({ text, url, title, classification });
  }
}

module.exports = { verifyClaim };
