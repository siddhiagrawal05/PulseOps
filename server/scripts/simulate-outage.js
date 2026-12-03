const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const SUPERVISOR_URL = process.env.SUPERVISOR_URL || 'http://localhost:4100';
const API_URL = process.env.API_URL || 'http://localhost:5000';
const HEAL_TOKEN = process.env.HEAL_TOKEN || 'pulseops-heal-token';

const COLORS = { red: '\x1b[31m', green: '\x1b[32m', yellow: '\x1b[33m', cyan: '\x1b[36m', dim: '\x1b[2m', reset: '\x1b[0m' };
const paint = (color, text) => `${COLORS[color]}${text}${COLORS.reset}`;

const COMPONENTS = ['login', 'feed', 'stories', 'dms', 'checkout', 'refunds'];
const STATES = ['down', 'slow', 'error', 'wrong-content', 'ok'];

function parseArgs(argv) {
  return argv.reduce((acc, arg) => {
    const match = /^--([^=]+)(?:=(.*))?$/.exec(arg);
    if (match) acc[match[1]] = match[2] === undefined ? true : match[2];
    return acc;
  }, {});
}

const HELP = `
${paint('cyan', 'PulseOps outage simulator')}

Usage: npm run simulate -- --mode=<mode> [options]

Modes:
  crash        Kill a demo service. Auto-heal restarts it and closes the incident by itself.
  crash-hard   Kill a service AND make restarts fail. Auto-heal gives up and pages the on-call engineer.
  recover      The engineer's fix: repair and start the service again.
               crash, crash-hard and recover accept --service=<pixelgram|payflow> (default pixelgram)
  component    Break one component: --component=<${COMPONENTS.join('|')}> --state=<${STATES.join('|')}>
  reports      Send fake "Not working for me" reports: --slug=pixelgram --count=3
  job-stop     Stop the backup job's heartbeats (it goes down after about 45 seconds)
  job-fail     Make the backup job report a failure (down immediately)
  job-start    Resume the backup job's heartbeats
  status       Show the demo service status.

Examples:
  npm run simulate -- --mode=crash
  npm run simulate -- --mode=crash-hard
  npm run simulate -- --mode=component --component=dms --state=down
  npm run simulate -- --mode=component --component=feed --state=slow
  npm run simulate -- --mode=recover
  npm run simulate -- --mode=component --component=feed --state=wrong-content
  npm run simulate -- --mode=reports --count=3
  npm run simulate -- --mode=job-stop
`;

async function call(url, options = {}) {
  let response;
  try {
    response = await fetch(url, {
      method: options.method || 'GET',
      headers: { 'Content-Type': 'application/json', 'x-heal-token': HEAL_TOKEN, ...(options.headers || {}) },
      body: options.body ? JSON.stringify(options.body) : undefined,
    });
  } catch (err) {
    throw new Error(`Cannot reach ${url}. Is it running? (${err.cause ? err.cause.code : err.message})`);
  }
  const text = await response.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch (err) {
    data = { raw: text };
  }
  return { status: response.status, data };
}

async function run() {
  const args = parseArgs(process.argv.slice(2));
  const mode = args.mode;

  if (!mode || args.help) {
    console.log(HELP);
    return;
  }

  if (mode === 'status') {
    const { data } = await call(`${SUPERVISOR_URL}/status`);
    console.log(paint('cyan', 'Demo services:'));
    console.table(
      data.services.map((s) => ({ name: s.name, port: s.port, running: s.running, healBlocked: s.healBlocked, restarts: s.restarts }))
    );
    console.log(`Backup job heartbeats: ${data.backupJob.enabled ? 'running' : 'stopped'} (last result: ${data.backupJob.lastResult})`);
    return;
  }

  if (mode === 'crash' || mode === 'crash-hard') {
    const hard = mode === 'crash-hard';
    const service = args.service || 'pixelgram';
    const { status, data } = await call(`${SUPERVISOR_URL}/crash`, { method: 'POST', body: { hard, service } });
    if (status >= 300) throw new Error(data.error || `Supervisor returned ${status}`);
    console.log(paint('red', `${service} crashed${hard ? ' (restarts will fail until you run --mode=recover)' : ''}.`));
    console.log(
      hard
        ? 'Watch PulseOps: incident opens, auto-heal tries and fails, then the on-call engineer is paged and escalation starts.'
        : 'Watch PulseOps: incident opens, auto-heal restarts the service, and the incident closes by itself.'
    );
    return;
  }

  if (mode === 'recover') {
    const service = args.service || 'pixelgram';
    const { status, data } = await call(`${SUPERVISOR_URL}/recover`, { method: 'POST', body: { service } });
    if (status >= 300) throw new Error(data.error || `Supervisor returned ${status}`);
    console.log(paint('green', data.message || 'Service recovered.'));
    console.log('Health checks will turn green within about 10 seconds. Then resolve the incident in PulseOps.');
    return;
  }

  if (mode === 'component') {
    const component = args.component;
    const state = args.state || 'down';
    if (!COMPONENTS.includes(component)) throw new Error(`--component must be one of: ${COMPONENTS.join(', ')}`);
    if (!STATES.includes(state)) throw new Error(`--state must be one of: ${STATES.join(', ')}`);
    const { status, data } = await call(`${SUPERVISOR_URL}/chaos`, { method: 'POST', body: { component, state } });
    if (status >= 300) throw new Error(data.error || `Supervisor returned ${status}`);
    const color = state === 'ok' ? 'green' : state === 'slow' ? 'yellow' : 'red';
    console.log(paint(color, `${component} is now ${state}.`));
    return;
  }

  if (mode.startsWith('job-')) {
    const action = mode.slice(4);
    if (!['stop', 'start', 'fail'].includes(action)) throw new Error('Use --mode=job-stop, job-start or job-fail');
    const { status, data } = await call(`${SUPERVISOR_URL}/job`, { method: 'POST', body: { action } });
    if (status >= 300) throw new Error(data.error || `Supervisor returned ${status}`);
    console.log(paint(action === 'start' ? 'green' : 'red', data.message));
    if (action === 'stop') console.log('The Database Backup heartbeat check will go down after about 45 seconds.');
    return;
  }

  if (mode === 'reports') {
    const slug = args.slug || 'pixelgram';
    const count = Math.min(5, Math.max(1, parseInt(args.count, 10) || 3));
    for (let i = 1; i <= count; i += 1) {
      const { status, data } = await call(`${API_URL}/api/public/services/${slug}/reports`, { method: 'POST', body: {} });
      if (status >= 300) {
        console.log(paint('yellow', `Report ${i}: ${data.message}`));
      } else {
        console.log(`Report ${i}: ${data.data.count}/${data.data.threshold} reports in the last ${data.data.windowMinutes} min`);
      }
    }
    return;
  }

  throw new Error(`Unknown mode "${mode}". Run without arguments to see help.`);
}

run().catch((err) => {
  console.error(paint('red', `Error: ${err.message}`));
  process.exit(1);
});
