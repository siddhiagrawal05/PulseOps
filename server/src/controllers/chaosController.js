const config = require('../config/env');
const { Service, AuditLog } = require('../models');
const { request } = require('../utils/httpClient');
const asyncHandler = require('../utils/asyncHandler');
const AppError = require('../utils/AppError');
const audit = require('../services/auditService');
const spikeDetector = require('../services/spikeDetector');
const { emitOps } = require('../sockets');

const SERVICES = { pixelgram: 'PixelGram', payflow: 'PayFlow API' };
const SLUGS = { pixelgram: 'pixelgram', payflow: 'payflow-api' };
const COMPONENTS = {
  login: 'pixelgram',
  feed: 'pixelgram',
  stories: 'pixelgram',
  dms: 'pixelgram',
  checkout: 'payflow',
  refunds: 'payflow',
};
const STATES = ['down', 'slow', 'error', 'wrong-content', 'ok'];

const SCENARIOS = [
  {
    id: 'crash',
    title: 'Crash a service',
    description:
      'Kills the app process. PulseOps opens an incident, restarts it automatically and closes the incident with no human involved.',
    expect: 'Incident opens → auto-heal restarts → incident closes by itself (about 15 seconds)',
    tone: 'red',
    needs: ['service'],
  },
  {
    id: 'crash-hard',
    title: 'Hard crash (auto-heal fails)',
    description: 'Kills the app and makes every restart fail, like a bad deploy. Auto-heal gives up and the on-call engineer is paged.',
    expect: 'Auto-heal tries twice → on-call engineer paged → escalates to lead, then admin',
    tone: 'red',
    needs: ['service'],
  },
  {
    id: 'recover',
    title: 'Recover a service',
    description: "The engineer's fix: repairs the app and starts it again. Health checks turn green within about 10 seconds.",
    expect: 'Components turn green → resolve the incident and generate the postmortem',
    tone: 'green',
    needs: ['service'],
  },
  {
    id: 'component',
    title: 'Break one component',
    description:
      'Makes a single feature fail while the rest of the app keeps working: down, slow, returning errors or showing the wrong page.',
    expect: 'Only that component turns red or orange → incident for that component',
    tone: 'orange',
    needs: ['component', 'state'],
  },
  {
    id: 'reports',
    title: 'Users report a problem',
    description: 'Simulates five real users pressing "Not working for me" on the public status page within a few seconds.',
    expect: 'Report spike detected → incident opens even though health checks look fine',
    tone: 'purple',
    needs: ['service'],
  },
  {
    id: 'job-stop',
    title: 'Stop the backup job',
    description: 'The nightly database backup stops sending heartbeats, like a stuck cron job.',
    expect: 'Database Backup goes down after about 60 seconds → incident opens',
    tone: 'amber',
    needs: [],
  },
  {
    id: 'job-fail',
    title: 'Backup job fails',
    description: 'The backup job reports "disk full on backup volume".',
    expect: 'Database Backup goes down immediately → incident opens',
    tone: 'amber',
    needs: [],
  },
  {
    id: 'job-start',
    title: 'Resume the backup job',
    description: 'The backup job starts sending heartbeats again.',
    expect: 'Database Backup turns green again',
    tone: 'green',
    needs: [],
  },
];

async function supervisor(path, body) {
  let res;
  try {
    res = await request({
      url: `${config.supervisorUrl}${path}`,
      method: body ? 'POST' : 'GET',
      headers: { 'x-heal-token': config.healToken },
      body,
      timeoutMs: 8000,
    });
  } catch (err) {
    throw new AppError('The demo services are not running. Start them with "npm run dev" from the project folder.', 503);
  }
  let data = {};
  try {
    data = JSON.parse(res.body);
  } catch (err) {
    data = {};
  }
  if (res.statusCode >= 300) throw new AppError(data.error || `Demo services returned ${res.statusCode}`, 502);
  return data;
}

const getChaos = asyncHandler(async (req, res) => {
  let status = null;
  let reachable = true;
  try {
    status = await supervisor('/status');
  } catch (err) {
    reachable = false;
  }
  res.json({
    success: true,
    data: {
      reachable,
      scenarios: SCENARIOS,
      services: Object.entries(SERVICES).map(([id, name]) => ({ id, name })),
      components: Object.entries(COMPONENTS).map(([id, service]) => ({ id, service })),
      states: STATES,
      status,
    },
  });
});

async function sendReports(slug) {
  const service = await Service.findOne({ slug });
  if (!service) throw new AppError(`No service with slug "${slug}"`, 404);
  let last = null;
  for (let i = 1; i <= service.reportThreshold; i += 1) {
    last = await spikeDetector.recordReport({ service, ip: `chaos-lab-user-${Date.now()}-${i}` });
  }
  return `${service.reportThreshold} users reported ${service.name}. ${last.count} reports in the last ${last.windowMinutes} minutes.`;
}

const runScenario = asyncHandler(async (req, res) => {
  const { scenario, service = 'pixelgram', component, state } = req.body;
  const definition = SCENARIOS.find((s) => s.id === scenario);
  if (!definition) throw new AppError(`Unknown scenario "${scenario}"`, 400);
  if (definition.needs.includes('service') && !SERVICES[service]) throw new AppError('Choose PixelGram or PayFlow API', 400);
  if (definition.needs.includes('component') && !COMPONENTS[component]) throw new AppError('Choose a component to break', 400);
  if (definition.needs.includes('state') && !STATES.includes(state)) throw new AppError('Choose what should happen to it', 400);

  let message;
  if (scenario === 'crash' || scenario === 'crash-hard') {
    await supervisor('/crash', { service, hard: scenario === 'crash-hard' });
    message = `${SERVICES[service]} was ${scenario === 'crash-hard' ? 'hard-crashed (restarts will fail)' : 'crashed'}`;
  } else if (scenario === 'recover') {
    await supervisor('/recover', { service });
    message = `${SERVICES[service]} was repaired and started again`;
  } else if (scenario === 'component') {
    await supervisor('/chaos', { component, state });
    message = state === 'ok' ? `${component} was set back to normal` : `${component} on ${SERVICES[COMPONENTS[component]]} is now ${state}`;
  } else if (scenario === 'reports') {
    message = await sendReports(SLUGS[service]);
  } else {
    const action = scenario.slice(4);
    await supervisor('/job', { action });
    message = { stop: 'Backup job heartbeats stopped', fail: 'Backup job reported a failure', start: 'Backup job heartbeats resumed' }[
      action
    ];
  }

  const entry = await audit.log({
    action: `chaos.${scenario}`,
    actor: req.user,
    message: `Chaos Lab: ${message}`,
    meta: { scenario, service, component, state },
  });
  const event = { _id: entry._id, scenario, message, actorLabel: req.user.name, createdAt: entry.createdAt };
  emitOps('chaos:ran', event);

  res.json({ success: true, message, data: event });
});

const chaosHistory = asyncHandler(async (req, res) => {
  const items = await AuditLog.find({ action: /^chaos\./ })
    .sort({ createdAt: -1 })
    .limit(15);
  res.json({
    success: true,
    data: items.map((e) => ({
      _id: e._id,
      scenario: e.action.slice(6),
      message: e.message.replace(/^Chaos Lab: /, ''),
      actorLabel: e.actorLabel,
      createdAt: e.createdAt,
    })),
  });
});

module.exports = { getChaos, runScenario, chaosHistory };
