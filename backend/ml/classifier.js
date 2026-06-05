// backend/ml/classifier.js
// Lightweight, dependency-free ML claim classifier.
//
// Approach (pure JS, no external deps):
//   1. Tokenize each text into word unigrams + word bigrams + character
//      3-grams. This char/word n-gram mix gives robustness to short claims and
//      morphological variation without any model files.
//   2. Build a TF-IDF vector for every SEED example (IDF computed across the
//      whole seed corpus) and cache them at module load.
//   3. To classify an input claim, build its TF-IDF vector with the same IDF,
//      then compute cosine similarity to every seed example. A category's score
//      is the AVERAGE cosine similarity over its examples; the highest-scoring
//      category wins.
//   4. riskScore (0-100) is derived from how similar the claim is to the
//      inherently risky categories (scam / finance / health) plus a small boost
//      from explicit risk-cue keyword matches.
//   5. signals = the matched human-readable risk cues.
//
// Contract:
//   module.exports = { classifyClaim }
//   classifyClaim(text) -> { category, riskScore /*0-100*/, signals: string[] }

'use strict';

const { SEED } = require('./seedData');

// Categories that inherently carry elevated risk of harm / fraud.
const RISKY_CATEGORIES = new Set(['scam', 'finance', 'health']);

// Human-readable risk cues. If the cue's keyword/phrase appears in the claim,
// we add its signal label and bump the risk score.
const RISK_CUES = [
  { kw: 'guaranteed', signal: 'Guaranteed return', weight: 18 },
  { kw: 'guarantee', signal: 'Guaranteed outcome', weight: 14 },
  { kw: '10x', signal: 'Unrealistic timeline', weight: 16 },
  { kw: '1000%', signal: 'Unrealistic return', weight: 16 },
  { kw: 'risk-free', signal: 'Risk-free promise', weight: 16 },
  { kw: 'risk free', signal: 'Risk-free promise', weight: 16 },
  { kw: 'double your', signal: 'Unrealistic return', weight: 14 },
  { kw: 'passive income', signal: 'Get-rich-quick promise', weight: 10 },
  { kw: 'cure', signal: 'Unproven medical cure', weight: 16 },
  { kw: 'cures', signal: 'Unproven medical cure', weight: 16 },
  { kw: 'reverses', signal: 'Unproven medical claim', weight: 12 },
  { kw: 'miracle', signal: 'Miracle claim', weight: 14 },
  { kw: 'detox', signal: 'Pseudoscientific health claim', weight: 10 },
  { kw: 'no proof', signal: 'No supporting proof', weight: 14 },
  { kw: 'no evidence', signal: 'No supporting evidence', weight: 14 },
  { kw: 'no data', signal: 'No supporting data', weight: 10 },
  { kw: 'act now', signal: 'Urgency / pressure', weight: 14 },
  { kw: 'limited time', signal: 'Urgency / pressure', weight: 12 },
  { kw: 'expires', signal: 'Urgency / pressure', weight: 10 },
  { kw: 'free iphone', signal: 'Too-good-to-be-true prize', weight: 18 },
  { kw: 'you have won', signal: 'Prize / lottery lure', weight: 18 },
  { kw: 'gift card', signal: 'Gift-card payment request', weight: 18 },
  { kw: 'wire', signal: 'Wire-transfer request', weight: 12 },
  { kw: 'shipping fee', signal: 'Advance-fee request', weight: 14 },
  { kw: 'processing fee', signal: 'Advance-fee request', weight: 14 },
  { kw: 'verify your password', signal: 'Credential phishing', weight: 18 },
  { kw: 'click this link', signal: 'Suspicious link', weight: 12 },
  { kw: 'secret', signal: 'Unverifiable secret method', weight: 8 },
  { kw: 'carbon neutral', signal: 'Environmental claim without verifiable audit', weight: 8 },
  { kw: 'net-zero', signal: 'Environmental claim without verifiable audit', weight: 8 },
  { kw: 'hoax', signal: 'Denialist framing', weight: 8 }
];

// ---------------------------------------------------------------------------
// Tokenization: word unigrams + word bigrams + character 3-grams.
// ---------------------------------------------------------------------------
function tokenize(text) {
  const lower = String(text || '').toLowerCase();
  // Word tokens: letters/digits sequences.
  const words = lower.match(/[a-z0-9]+/g) || [];

  const tokens = [];

  // Word unigrams.
  for (const w of words) tokens.push('w:' + w);

  // Word bigrams (capture short phrases like "lemon water").
  for (let i = 0; i < words.length - 1; i++) {
    tokens.push('b:' + words[i] + '_' + words[i + 1]);
  }

  // Character 3-grams over the collapsed alphanumeric+space string.
  const collapsed = lower.replace(/[^a-z0-9]+/g, ' ').trim();
  for (let i = 0; i < collapsed.length - 2; i++) {
    const gram = collapsed.slice(i, i + 3);
    if (gram.indexOf('  ') === -1) tokens.push('c:' + gram);
  }

  return tokens;
}

// Build a raw term-frequency map from a token list.
function termFreq(tokens) {
  const tf = new Map();
  for (const t of tokens) tf.set(t, (tf.get(t) || 0) + 1);
  return tf;
}

// ---------------------------------------------------------------------------
// Build the model from SEED once at module load.
// ---------------------------------------------------------------------------
function buildModel(seed) {
  const docs = seed.map((s) => ({
    category: s.category,
    tf: termFreq(tokenize(s.text))
  }));

  // Document frequency for IDF.
  const df = new Map();
  for (const doc of docs) {
    for (const term of doc.tf.keys()) {
      df.set(term, (df.get(term) || 0) + 1);
    }
  }

  const N = docs.length;
  const idf = new Map();
  for (const [term, freq] of df.entries()) {
    // Smoothed IDF.
    idf.set(term, Math.log((N + 1) / (freq + 1)) + 1);
  }

  // Precompute each seed doc's TF-IDF vector (as a Map) and its norm.
  const vectors = docs.map((doc) => {
    const vec = new Map();
    let sumSq = 0;
    for (const [term, count] of doc.tf.entries()) {
      const weight = count * (idf.get(term) || 0);
      if (weight !== 0) {
        vec.set(term, weight);
        sumSq += weight * weight;
      }
    }
    return { category: doc.category, vec, norm: Math.sqrt(sumSq) };
  });

  // Count examples per category for averaging.
  const perCategoryCount = {};
  for (const d of docs) {
    perCategoryCount[d.category] = (perCategoryCount[d.category] || 0) + 1;
  }

  return { idf, vectors, perCategoryCount };
}

const MODEL = buildModel(SEED);

// Build a TF-IDF vector (Map) + norm for an arbitrary input using the model IDF.
function vectorizeInput(text) {
  const tf = termFreq(tokenize(text));
  const vec = new Map();
  let sumSq = 0;
  for (const [term, count] of tf.entries()) {
    const idf = MODEL.idf.get(term);
    // Unknown terms (not in seed corpus) get a small default IDF so they still
    // contribute a little to char-gram overlap rather than being dropped.
    const w = count * (idf != null ? idf : 1);
    if (w !== 0) {
      vec.set(term, w);
      sumSq += w * w;
    }
  }
  return { vec, norm: Math.sqrt(sumSq) };
}

// Cosine similarity between two {vec,norm} structures.
function cosine(a, b) {
  if (a.norm === 0 || b.norm === 0) return 0;
  // Iterate over the smaller vector for efficiency.
  let small = a.vec;
  let large = b.vec;
  if (a.vec.size > b.vec.size) {
    small = b.vec;
    large = a.vec;
  }
  let dot = 0;
  for (const [term, w] of small.entries()) {
    const w2 = large.get(term);
    if (w2 !== undefined) dot += w * w2;
  }
  return dot / (a.norm * b.norm);
}

function clamp(n) {
  return Math.max(0, Math.min(100, Math.round(n)));
}

// ---------------------------------------------------------------------------
// classifyClaim — public API.
// ---------------------------------------------------------------------------
function classifyClaim(text) {
  const input = vectorizeInput(text);

  // Sum cosine similarity per category, then average over example count.
  const sumByCat = {};
  for (const sv of MODEL.vectors) {
    const sim = cosine(input, sv);
    sumByCat[sv.category] = (sumByCat[sv.category] || 0) + sim;
  }

  let bestCategory = 'general';
  let bestAvg = -1;
  const avgByCat = {};
  for (const cat of Object.keys(MODEL.perCategoryCount)) {
    const avg = (sumByCat[cat] || 0) / MODEL.perCategoryCount[cat];
    avgByCat[cat] = avg;
    if (avg > bestAvg) {
      bestAvg = avg;
      bestCategory = cat;
    }
  }

  // If nothing matched at all (no overlap with the corpus), default to general.
  if (bestAvg <= 0) bestCategory = 'general';

  // ---- Risk score ------------------------------------------------------
  // Base similarity to risky categories (scam/finance/health), scaled to 0-100.
  let riskAffinity = 0;
  for (const cat of RISKY_CATEGORIES) {
    riskAffinity = Math.max(riskAffinity, avgByCat[cat] || 0);
  }
  // Cosine averages are typically small (~0.05-0.5); scale generously.
  let riskScore = riskAffinity * 140;

  // ---- Keyword risk cues ----------------------------------------------
  const lower = String(text || '').toLowerCase();
  const signals = [];
  const seenSignals = new Set();
  for (const cue of RISK_CUES) {
    if (lower.includes(cue.kw)) {
      riskScore += cue.weight;
      if (!seenSignals.has(cue.signal)) {
        seenSignals.add(cue.signal);
        signals.push(cue.signal);
      }
    }
  }

  // If the best category is itself a risky one, ensure a sensible floor.
  if (RISKY_CATEGORIES.has(bestCategory) && riskScore < 30) {
    riskScore = 30;
  }

  return {
    category: bestCategory,
    riskScore: clamp(riskScore),
    signals
  };
}

module.exports = { classifyClaim };
