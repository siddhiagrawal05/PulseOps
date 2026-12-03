const http = require('http');
const mongoose = require('mongoose');
const config = require('./config/env');
const connectDB = require('./config/db');
const app = require('./app');
const { initSockets, closeSockets } = require('./sockets');
const monitor = require('./services/monitor');
const escalation = require('./services/escalation');
const rollup = require('./services/rollup');
const autoHeal = require('./services/autoHeal');
const ai = require('./services/ai');
const demoRunner = require('./services/demoRunner');
const fileLogger = require('./utils/fileLogger');
const { seedIfEmpty } = require('../scripts/seedData');

async function start() {
  await connectDB();

  if (config.autoSeed) {
    const seeded = await seedIfEmpty();
    if (seeded) console.log('Empty database detected: demo data loaded. Log in with admin@pulseops.dev / Pulse@123');
  }

  const server = http.createServer(app);
  initSockets(server);

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(config.port, resolve);
  });

  console.log(`PulseOps API running on http://localhost:${config.port} (${config.env})`);
  console.log(`AI engine: ${ai.isEnabled() ? `Gemini (${config.gemini.model})` : 'rules engine (set GEMINI_API_KEY to enable Gemini)'}`);

  demoRunner.start();
  if (config.monitorEnabled) await monitor.start();
  escalation.start();
  rollup.start();

  let shuttingDown = false;
  const shutdown = async (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`\n${signal} received. Shutting down gracefully...`);
    monitor.stop();
    demoRunner.stop();
    escalation.stop();
    rollup.stop();
    autoHeal.stopAll();
    closeSockets();
    server.close();
    await mongoose.connection.close();
    fileLogger.closeAll();
    console.log('Goodbye.');
    process.exit(0);
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

start().catch((err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`Port ${config.port} is already in use. Stop the other process or change PORT in server/.env.`);
  } else {
    console.error('Failed to start PulseOps:', err.message);
  }
  process.exit(1);
});
