// backend/app.js
// Shared Express app for local development and Vercel serverless functions.

require('./loadEnv');

const path = require('path');
const express = require('express');
const cors = require('cors');

const verifyRouter = require('./routes/verify');
const { history } = require('./store');

const app = express();

app.use(cors());
app.use(express.json({ limit: '1mb' }));
app.locals.history = history;

function sendHealth(res) {
  res.status(200).json({ ok: true, service: 'veritrace-backend' });
}

// Keep both paths so local and Vercel health checks work.
app.get('/health', (req, res) => sendHealth(res));
app.get('/api/health', (req, res) => sendHealth(res));

app.use(express.static(path.join(__dirname, '..', 'web')));
app.use('/api', verifyRouter);

module.exports = app;
