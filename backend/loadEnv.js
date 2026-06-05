// backend/loadEnv.js
// Minimal .env loader — zero dependencies (Node built-ins only), so it respects
// the project's "express + cors only" rule. Reads KEY=VALUE lines and sets them
// on process.env WITHOUT overriding variables already present in the real
// environment. Looks for .env next to the backend, then at the project root.
//
// Usage: require this FIRST in server.js, before anything reads process.env.

'use strict';

const fs = require('fs');
const path = require('path');

function applyEnvFile(file) {
  if (!fs.existsSync(file)) return false;
  const text = fs.readFileSync(file, 'utf8');
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    // Strip matching surrounding quotes.
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    // Real environment variables win over .env.
    if (key && !(key in process.env)) process.env[key] = val;
  }
  return true;
}

const candidates = [
  path.join(__dirname, '.env'),        // backend/.env
  path.join(__dirname, '..', '.env')   // project-root/.env
];

const loaded = candidates.filter(applyEnvFile);
if (loaded.length) {
  console.log('[env] loaded ' + loaded.join(', '));
}

module.exports = {};
