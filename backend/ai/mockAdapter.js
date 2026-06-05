// backend/ai/mockAdapter.js
// Deterministic, offline mock AI adapter. No external dependencies, no API key.
// Produces realistic verification output keyed off the classifier category and
// keyword heuristics. Reproduces the three canonical demo outputs precisely.
//
// Contract:
//   verifyClaim({ text, url, title, classification })
//     -> Promise<{ label, trustScore, confidence, explanation,
//                  sources:[{title,url}], riskSignals:string[], suggestedAction }>

'use strict';

// ---- Reusable source references -------------------------------------------
const SOURCES = {
  health: [
    { title: 'American Diabetes Association', url: 'https://diabetes.org' },
    { title: 'World Health Organization', url: 'https://www.who.int' }
  ],
  finance: [
    { title: 'U.S. SEC — Investor Alerts', url: 'https://www.sec.gov/investor/alerts' },
    { title: 'FTC — Investment Scams', url: 'https://consumer.ftc.gov/articles/investment-scams' }
  ],
  scam: [
    { title: 'FTC — How to Avoid a Scam', url: 'https://consumer.ftc.gov/articles/how-avoid-scam' },
    { title: 'FBI — Common Scams and Crimes', url: 'https://www.fbi.gov/how-we-can-help-you/scams-and-safety/common-scams-and-crimes' }
  ],
  climate: [
    { title: 'IPCC — Reports', url: 'https://www.ipcc.ch/reports' },
    { title: 'Greenhouse Gas Protocol', url: 'https://ghgprotocol.org' }
  ],
  product: [
    { title: 'FTC — Endorsements & Reviews', url: 'https://www.ftc.gov/business-guidance/resources/ftcs-endorsement-guides' },
    { title: 'Consumer Reports', url: 'https://www.consumerreports.org' }
  ],
  'ai-generated': [
    { title: 'AP News — Verifying Sources', url: 'https://www.ap.org' },
    { title: 'Reuters Fact Check', url: 'https://www.reuters.com/fact-check' }
  ],
  general: [
    { title: 'Snopes — Fact Checking', url: 'https://www.snopes.com' },
    { title: 'Reuters Fact Check', url: 'https://www.reuters.com/fact-check' }
  ]
};

// Pick 1-3 plausible sources for a category, always returning at least one.
function sourcesFor(category) {
  return (SOURCES[category] || SOURCES.general).slice(0, 2);
}

// Clamp a number into the 0-100 range.
function clamp(n) {
  return Math.max(0, Math.min(100, Math.round(n)));
}

// ---------------------------------------------------------------------------
// verifyClaim: deterministic mock verification.
// ---------------------------------------------------------------------------
async function verifyClaim({ text, url, title, classification } = {}) {
  const claim = String(text || '');
  const lower = claim.toLowerCase();
  const cls = classification || {};
  const category = cls.category || 'general';
  const riskScore = typeof cls.riskScore === 'number' ? cls.riskScore : 50;
  const baseSignals = Array.isArray(cls.signals) ? cls.signals.slice() : [];

  // ===== Canonical demo case 1: lemon water cures diabetes =================
  if (lower.includes('lemon water') && lower.includes('diabetes')) {
    return {
      label: 'Misleading',
      trustScore: 15,
      confidence: 90,
      explanation:
        'No reliable medical evidence supports the claim that lemon water cures or ' +
        'reverses diabetes. Diabetes is a chronic metabolic condition managed with ' +
        'clinically proven treatments, diet, and medical supervision. Presenting an ' +
        'unproven home remedy as a cure is misleading and potentially harmful.',
      sources: sourcesFor('health'),
      riskSignals: ['Unproven medical cure', 'No clinical evidence', 'Potential health harm'],
      suggestedAction:
        'Do not rely on this claim. Consult a qualified medical professional before ' +
        'making any changes to diabetes treatment.'
    };
  }

  // ===== Canonical demo case 2: guaranteed 10x / returns ===================
  if (lower.includes('guaranteed') && (lower.includes('10x') || lower.includes('returns'))) {
    return {
      label: 'Scam Risk',
      trustScore: 5,
      confidence: 92,
      explanation:
        'Guaranteed high returns over short timeframes are a hallmark of investment ' +
        'fraud. Legitimate investments cannot guarantee returns, and promises of ' +
        '"10x" or fixed payouts combined with urgency are classic pressure tactics ' +
        'used in Ponzi and high-yield investment scams.',
      sources: sourcesFor('finance'),
      riskSignals: ['Guaranteed return', 'Unrealistic timeline', 'Financial pressure'],
      suggestedAction:
        'Avoid sending any payment or investment until the opportunity is ' +
        'independently verified with a licensed financial advisor or regulator.'
    };
  }

  // ===== Canonical demo case 3: 100% carbon neutral / no proof =============
  if (lower.includes('carbon neutral') && (lower.includes('no proof') || lower.includes('100%'))) {
    return {
      label: 'Unclear',
      trustScore: 40,
      confidence: 60,
      explanation:
        'A "100% carbon neutral" claim cannot be assessed without a verifiable carbon ' +
        'accounting method and independent audit. Unsubstantiated environmental claims ' +
        'may constitute greenwashing if no emissions data or third-party certification ' +
        'is provided.',
      sources: sourcesFor('climate'),
      riskSignals: ['Environmental claim without verifiable audit'],
      suggestedAction:
        'Ask for the carbon accounting methodology, third-party certification, and a ' +
        'published emissions report before accepting the claim.'
    };
  }

  // ===== Canonical demo case 4: well-known true fact (Eiffel Tower) ========
  if (lower.includes('eiffel tower') && lower.includes('paris')) {
    return {
      label: 'Likely True',
      trustScore: 95,
      confidence: 88,
      explanation:
        'This is a well-established, widely documented fact. The Eiffel Tower is in ' +
        'Paris, France, and was completed in 1889. It matches authoritative ' +
        'encyclopedic and historical records.',
      sources: sourcesFor('general'),
      riskSignals: [],
      suggestedAction: 'No action needed — this claim aligns with established public records.'
    };
  }

  // ===== Generic, category-driven fallback ================================
  return genericResult({ lower, category, riskScore, baseSignals });
}

// ---------------------------------------------------------------------------
// genericResult: sensible deterministic output derived from category + risk.
// Higher riskScore -> lower trustScore. Keyword cues nudge label/signals.
// ---------------------------------------------------------------------------
function genericResult({ lower, category, riskScore, baseSignals }) {
  const signals = baseSignals.slice();

  // Keyword cue boosts (light heuristics layered on top of classifier signals).
  const KEYWORD_CUES = [
    { kw: 'guaranteed', sig: 'Guaranteed outcome' },
    { kw: 'cure', sig: 'Unproven cure' },
    { kw: 'miracle', sig: 'Miracle claim' },
    { kw: 'no proof', sig: 'No supporting proof' },
    { kw: 'no evidence', sig: 'No supporting evidence' },
    { kw: 'risk-free', sig: 'Risk-free promise' },
    { kw: 'act now', sig: 'Urgency / pressure' },
    { kw: 'limited time', sig: 'Urgency / pressure' },
    { kw: 'secret', sig: 'Unverifiable secret method' }
  ];
  for (const cue of KEYWORD_CUES) {
    if (lower.includes(cue.kw) && !signals.includes(cue.sig)) signals.push(cue.sig);
  }

  // trustScore is inversely related to riskScore, with a category floor/ceiling.
  let trustScore = clamp(100 - riskScore);

  // Confidence: more keyword/classifier signals -> more confident.
  let confidence = clamp(55 + signals.length * 8);

  // Map (category, riskScore) to a label. Scam is treated aggressively: a claim
  // the classifier already put in the scam bucket is surfaced as a clear "Scam
  // Risk" rather than a soft "Unclear", so genuine scam patterns (lottery,
  // gift-card, phishing) land correctly instead of looking unsure.
  let label;
  if (category === 'scam' && riskScore >= 25) {
    label = 'Scam Risk';
  } else if (riskScore >= 75) {
    label = (category === 'scam' || category === 'finance') ? 'Scam Risk' : 'Likely False';
  } else if (riskScore >= 55) {
    label = (category === 'finance') ? 'Scam Risk' : 'Misleading';
  } else if (riskScore >= 40) {
    label = 'Unclear';
  } else {
    // Low risk does NOT mean verified true. With no positive evidence, report
    // honestly as "Unclear / not enough evidence". Genuinely known facts are
    // handled by the canonical cases above.
    label = 'Unclear';
  }

  // Category-specific explanation + action.
  let explanation;
  let suggestedAction;
  switch (category) {
    case 'health':
      explanation =
        'Health claims require peer-reviewed clinical evidence. This statement should ' +
        'be checked against recognized medical authorities before being trusted.';
      suggestedAction = 'Verify with a qualified medical professional or recognized health authority.';
      break;
    case 'finance':
    case 'scam':
      explanation =
        'Financial and money-related claims are frequent vehicles for fraud. Promises ' +
        'of high or guaranteed returns warrant strong skepticism.';
      suggestedAction = 'Do not transfer funds; verify independently with a licensed advisor or regulator.';
      break;
    case 'climate':
      explanation =
        'Environmental and sustainability claims should be backed by published data and ' +
        'independent certification to avoid greenwashing.';
      suggestedAction = 'Request the underlying data, methodology, and any third-party certification.';
      break;
    case 'product':
      explanation =
        'Product and review claims can be exaggerated or incentivized. Look for ' +
        'independent, verified reviews rather than promotional language.';
      suggestedAction = 'Cross-check with independent reviews and verified-purchase sources.';
      break;
    case 'ai-generated':
      explanation =
        'This content shows patterns consistent with AI-generated or synthetic text. ' +
        'Treat unsourced AI output as unverified until corroborated.';
      suggestedAction = 'Confirm the underlying facts against original, named primary sources.';
      break;
    default:
      explanation =
        'This claim could not be strongly corroborated. Cross-check it against ' +
        'reputable, independent fact-checking sources before sharing.';
      suggestedAction = 'Verify with reputable independent sources before sharing.';
  }

  // Refine label/explanation slightly when it clearly reads as trustworthy.
  if (label === 'Likely True') {
    confidence = clamp(confidence + 5);
  }

  // A clear scam verdict must read as low-trust and high-confidence.
  if (label === 'Scam Risk') {
    trustScore = clamp(Math.min(trustScore, 12));
    confidence = clamp(Math.max(confidence, 88));
  }

  // "Unclear / not enough evidence" must read as genuinely uncertain, not high-trust.
  if (label === 'Unclear') {
    trustScore = clamp(Math.min(trustScore, 50));
    confidence = clamp(Math.min(confidence, 55));
    explanation =
      'There is not enough evidence to confirm or refute this claim. It could not be ' +
      'corroborated against trusted sources, so it is reported as unverified rather ' +
      'than assumed true.';
    suggestedAction = 'Treat as unverified. Cross-check with reputable independent sources before relying on it.';
  }

  return {
    label,
    trustScore,
    confidence,
    explanation,
    sources: sourcesFor(category),
    riskSignals: signals,
    suggestedAction
  };
}

module.exports = { verifyClaim };
