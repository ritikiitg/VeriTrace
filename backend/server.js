// backend/server.js
// Local development entry point. The shared Express app lives in app.js so the
// same routes can run on Vercel serverless functions without starting a port.

const app = require('./app');

const PORT = process.env.PORT ? Number(process.env.PORT) : 8787;

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`VeriTrace backend listening on http://localhost:${PORT}`);
  });
}

module.exports = app;
