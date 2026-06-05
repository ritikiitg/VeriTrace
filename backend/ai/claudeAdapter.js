// backend/ai/claudeAdapter.js
// Real Anthropic Claude adapter (no SDK — uses global fetch). Same signature as
// the mock adapter. Builds a strict JSON-only verification prompt, calls the
// Messages API, parses the JSON, and returns it. On ANY failure it console.warns
// and delegates to mockAdapter.verifyClaim so the demo never breaks.
//
// Contract:
//   verifyClaim({ text, url, title, classification })
//     -> Promise<{ label, trustScore, confidence, explanation,
//                  sources:[{title,url}], riskSignals:string[], suggestedAction }>

'use strict';

const mockAdapter = require('./mockAdapter');

const ANTHROPIC_API_URL = 'https://api.anthropic.com/v1/messages';
const ANTHROPIC_VERSION = '2023-06-01';
const MODEL = 'claude-opus-4-8';

// Build the verification prompt. Instructs the model to return ONLY a JSON
// object matching the adapter return shape.
function buildPrompt({ text, url, title, classification }) {
  const cls = classification || {};
  return [
    'You are a fact-verification engine for the VeriTrace browser tool.',
    'Assess the following claim for truthfulness and risk.',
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
    'Include 1-3 plausible, reputable sources. Lower trustScore for higher risk.'
  ].join('\n');
}

// Extract the first balanced JSON object from a text blob (handles cases where
// the model wraps JSON in prose or code fences despite instructions).
function extractJson(raw) {
  if (!raw) return null;
  let s = String(raw).trim();

  // Strip markdown code fences if present.
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) s = fence[1].trim();

  // Try a direct parse first.
  try {
    return JSON.parse(s);
  } catch (_) {
    // Fall through to brace-scanning.
  }

  const start = s.indexOf('{');
  if (start === -1) return null;
  let depth = 0;
  for (let i = start; i < s.length; i++) {
    const ch = s[i];
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) {
        const candidate = s.slice(start, i + 1);
        try {
          return JSON.parse(candidate);
        } catch (_) {
          return null;
        }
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
// verifyClaim: real Claude call with graceful fallback to mock.
// ---------------------------------------------------------------------------
async function verifyClaim({ text, url, title, classification } = {}) {
  const apiKey = process.env.ANTHROPIC_API_KEY;

  // No key -> immediately fall back to mock (the adapter selector also guards
  // this, but we double-check so this module is safe to call directly).
  if (!apiKey) {
    console.warn('[claudeAdapter] ANTHROPIC_API_KEY not set; falling back to mock adapter.');
    return mockAdapter.verifyClaim({ text, url, title, classification });
  }

  try {
    const prompt = buildPrompt({ text, url, title, classification });

    const res = await fetch(ANTHROPIC_API_URL, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': ANTHROPIC_VERSION
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 1024,
        messages: [{ role: 'user', content: prompt }]
      })
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new Error(`Anthropic API ${res.status}: ${errBody.slice(0, 300)}`);
    }

    const data = await res.json();

    // Messages API returns { content: [ { type:"text", text:"..." }, ... ] }.
    const raw = Array.isArray(data.content)
      ? data.content.filter((c) => c && c.type === 'text').map((c) => c.text).join('\n')
      : '';

    const parsed = extractJson(raw);
    const normalized = normalize(parsed);

    if (!normalized) {
      throw new Error('Could not parse a valid JSON verification object from Claude response.');
    }

    return normalized;
  } catch (err) {
    console.warn('[claudeAdapter] Claude call failed; falling back to mock adapter:', err.message);
    return mockAdapter.verifyClaim({ text, url, title, classification });
  }
}

module.exports = { verifyClaim };
