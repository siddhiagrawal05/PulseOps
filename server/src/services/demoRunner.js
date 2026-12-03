const path = require('path');
const { spawn } = require('child_process');
const config = require('../config/env');

const SUPERVISOR = path.join(__dirname, '..', '..', '..', 'demo-service', 'supervisor.js');
let child = null;
let stopping = false;

function start() {
  if (!config.startDemoServices || child) return;
  stopping = false;
  child = spawn(process.execPath, [SUPERVISOR], {
    env: {
      ...process.env,
      PORT: '',
      HEAL_TOKEN: config.healToken,
      HEARTBEAT_URL: `http://localhost:${config.port}/api/heartbeat/hb_demo_backup_job`,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const forward = (stream) =>
    stream.on('data', (chunk) =>
      chunk
        .toString()
        .split('\n')
        .filter(Boolean)
        .forEach((line) => console.log(`[demo] ${line}`))
    );
  forward(child.stdout);
  forward(child.stderr);
  child.on('exit', (code) => {
    child = null;
    if (stopping) return;
    console.log(`[demo] demo services stopped (exit ${code}). Restarting in 3s`);
    setTimeout(start, 3000).unref();
  });
  console.log('Demo services (PixelGram, PayFlow, backup job) started inside this server');
}

function stop() {
  stopping = true;
  if (child) child.kill('SIGTERM');
}

module.exports = { start, stop };
