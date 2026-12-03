const http = require('http');
const path = require('path');
const { fork } = require('child_process');

const CONTROL_PORT = Number(process.env.SUPERVISOR_PORT) || 4100;
const HEAL_TOKEN = process.env.HEAL_TOKEN || 'pulseops-heal-token';
const SERVICE_FILE = path.join(__dirname, 'service.js');
const HEARTBEAT_URL = process.env.HEARTBEAT_URL || 'http://localhost:5000/api/heartbeat/hb_demo_backup_job';
const HEARTBEAT_EVERY_MS = Number(process.env.HEARTBEAT_EVERY_MS) || 20000;

const job = { enabled: true, lastSentAt: null, lastResult: null };

const services = {
  pixelgram: { port: 4000, components: ['login', 'feed', 'stories', 'dms'] },
  payflow: { port: 4001, components: ['checkout', 'refunds'] },
};

Object.values(services).forEach((service) => {
  Object.assign(service, { child: null, healBlocked: false, restarts: 0, startedAt: null, componentStates: {} });
});

const log = (message) => console.log(`[supervisor ${new Date().toLocaleTimeString()}] ${message}`);

function sendHeartbeat(status = 'ok', message = '') {
  const target = new URL(HEARTBEAT_URL);
  const body = JSON.stringify({ status, message });
  return new Promise((resolve) => {
    const req = http.request(
      target,
      { method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } },
      (res) => {
        res.resume();
        job.lastSentAt = new Date();
        job.lastResult = res.statusCode;
        resolve(res.statusCode);
      }
    );
    req.on('error', () => {
      job.lastResult = 'unreachable';
      resolve(null);
    });
    req.end(body);
  });
}

setInterval(() => {
  if (job.enabled) sendHeartbeat('ok', 'Backup completed');
}, HEARTBEAT_EVERY_MS).unref();

function startService(name) {
  const service = services[name];
  return new Promise((resolve, reject) => {
    if (service.child) {
      resolve();
      return;
    }
    const proc = fork(SERVICE_FILE, [], {
      env: { ...process.env, DEMO_NAME: name, DEMO_PORT: String(service.port), DEMO_COMPONENTS: service.components.join(',') },
    });
    service.child = proc;
    const timer = setTimeout(() => reject(new Error(`${name} did not start within 5 seconds`)), 5000);

    proc.on('message', (message) => {
      if (message && message.type === 'ready') {
        clearTimeout(timer);
        service.startedAt = new Date();
        service.componentStates = {};
        log(`${name} started (pid ${proc.pid}, port ${service.port})`);
        resolve();
      }
    });

    proc.on('exit', (code, signal) => {
      clearTimeout(timer);
      log(`${name} stopped (${signal || `exit code ${code}`})`);
      if (service.child === proc) {
        service.child = null;
        service.startedAt = null;
      }
    });
  });
}

function stopService(name) {
  const service = services[name];
  return new Promise((resolve) => {
    if (!service.child) {
      resolve();
      return;
    }
    service.child.once('exit', () => resolve());
    service.child.kill('SIGKILL');
  });
}

const send = (res, status, body) => {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
};

const readBody = (req) =>
  new Promise((resolve) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      try {
        resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {});
      } catch (err) {
        resolve({});
      }
    });
  });

const statusOf = (name) => {
  const s = services[name];
  return {
    name,
    port: s.port,
    running: Boolean(s.child),
    pid: s.child ? s.child.pid : null,
    healBlocked: s.healBlocked,
    restarts: s.restarts,
    startedAt: s.startedAt,
    components: s.components.map((component) => ({ name: component, state: s.componentStates[component] || 'ok' })),
  };
};

const requireService = (name) => {
  if (!services[name]) {
    const error = new Error(`Unknown service "${name}". Use one of: ${Object.keys(services).join(', ')}`);
    error.status = 404;
    throw error;
  }
  return services[name];
};

async function handle(req, body) {
  const [pathname] = req.url.split('?');
  const parts = pathname.split('/').filter(Boolean);

  if (req.headers['x-heal-token'] !== HEAL_TOKEN) {
    log(`rejected ${req.method} ${pathname}: missing or wrong token`);
    return [401, { error: 'This control API needs the x-heal-token header' }];
  }

  if (req.method === 'GET' && pathname === '/status') {
    return [200, { services: Object.keys(services).map(statusOf), backupJob: { ...job, url: HEARTBEAT_URL } }];
  }

  if (req.method === 'POST' && parts[0] === 'job') {
    if (body.action === 'stop') {
      job.enabled = false;
      log('BACKUP JOB: heartbeats stopped (simulating a stuck cron job)');
      return [200, { message: 'Backup job heartbeats stopped' }];
    }
    if (body.action === 'start') {
      job.enabled = true;
      await sendHeartbeat('ok', 'Backup completed');
      log('BACKUP JOB: heartbeats resumed');
      return [200, { message: 'Backup job heartbeats resumed' }];
    }
    if (body.action === 'fail') {
      await sendHeartbeat('fail', 'Backup failed: disk full on backup volume');
      log('BACKUP JOB: reported a failure');
      return [200, { message: 'Backup job reported a failure' }];
    }
    return [400, { error: 'Send { action: "stop" | "start" | "fail" }' }];
  }

  if (req.method === 'POST' && parts[0] === 'crash') {
    const name = body.service || 'pixelgram';
    const service = requireService(name);
    service.healBlocked = Boolean(body.hard);
    await stopService(name);
    log(service.healBlocked ? `HARD CRASH: ${name} killed and restarts will fail` : `CRASH: ${name} killed`);
    return [200, { message: service.healBlocked ? `${name} crashed. Restarts are blocked until /recover.` : `${name} crashed.` }];
  }

  if (req.method === 'POST' && parts[0] === 'restart') {
    const name = parts[1] || 'pixelgram';
    const service = requireService(name);
    if (service.healBlocked) {
      log(`restart of ${name} requested but it crashes on boot`);
      return [500, { error: 'Restart failed: service crashes on boot (bad config)' }];
    }
    await stopService(name);
    await startService(name);
    service.restarts += 1;
    log(`${name} restart #${service.restarts} complete`);
    return [200, { message: `${name} restarted`, restarts: service.restarts }];
  }

  if (req.method === 'POST' && parts[0] === 'recover') {
    const name = body.service || 'pixelgram';
    const service = requireService(name);
    service.healBlocked = false;
    await startService(name);
    log(`RECOVER: engineer fixed ${name}`);
    return [200, { message: `${name} fixed and running` }];
  }

  if (req.method === 'POST' && parts[0] === 'chaos') {
    const allowed = ['down', 'slow', 'error', 'wrong-content', 'ok'];
    const name = Object.keys(services).find((key) => services[key].components.includes(body.component));
    if (!name || !allowed.includes(body.state)) {
      return [400, { error: `Send { component, state }. state must be one of ${allowed.join(', ')}` }];
    }
    const service = services[name];
    if (!service.child) return [409, { error: `${name} is not running. Recover it first.` }];
    service.child.send({ type: 'chaos', component: body.component, state: body.state });
    if (body.state === 'ok') delete service.componentStates[body.component];
    else service.componentStates[body.component] = body.state;
    log(`CHAOS: ${name}/${body.component} -> ${body.state}`);
    return [200, { message: `${body.component} is now ${body.state}` }];
  }

  return [404, { error: 'Not found' }];
}

const control = http.createServer(async (req, res) => {
  try {
    const body = req.method === 'POST' ? await readBody(req) : {};
    const [status, payload] = await handle(req, body);
    send(res, status, payload);
  } catch (err) {
    log(`error: ${err.message}`);
    send(res, err.status || 500, { error: err.message });
  }
});

Promise.all(Object.keys(services).map(startService))
  .then(() => {
    control.listen(CONTROL_PORT, () => log(`control API listening on http://localhost:${CONTROL_PORT}`));
  })
  .catch((err) => {
    log(`failed to start: ${err.message}`);
    process.exit(1);
  });

const shutdown = async () => {
  log('shutting down');
  await Promise.all(Object.keys(services).map(stopService));
  process.exit(0);
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
