// backend/ai/adapter.js
// Adapter selector. Chooses the AI verification backend based on environment.
//
// Contract:
//   getAdapter() reads process.env.AI_PROVIDER ("mock" default | "gemini" | "claude").
//   - "mock"   -> returns the mock adapter (no key required).
//   - "gemini" -> returns the Gemini adapter ONLY if GEMINI_API_KEY (or
//                 GOOGLE_API_KEY) is set; otherwise console.warn and fall back to mock.
//   - "claude" -> returns the Claude adapter ONLY if ANTHROPIC_API_KEY is set;
//                 otherwise console.warn and fall back to the mock adapter.
//   Returned object exposes: verifyClaim({ text, url, title, classification })

'use strict';

const mockAdapter = require('./mockAdapter');
const claudeAdapter = require('./claudeAdapter');
const geminiAdapter = require('./geminiAdapter');

const PLACEHOLDER = 'PASTE_YOUR_GEMINI_API_KEY_HERE';

function hasGeminiKey() {
  const k = (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim();
  return !!k && k !== PLACEHOLDER;
}

function getAdapter() {
  const provider = (process.env.AI_PROVIDER || 'mock').toLowerCase();

  if (provider === 'gemini') {
    if (hasGeminiKey()) return geminiAdapter;
    console.warn(
      '[adapter] AI_PROVIDER="gemini" but no usable GEMINI_API_KEY; falling back to mock adapter.'
    );
    return mockAdapter;
  }

  if (provider === 'claude') {
    if (process.env.ANTHROPIC_API_KEY) return claudeAdapter;
    console.warn(
      '[adapter] AI_PROVIDER="claude" but ANTHROPIC_API_KEY is not set; falling back to mock adapter.'
    );
    return mockAdapter;
  }

  // Default / "mock".
  return mockAdapter;
}

module.exports = { getAdapter };
