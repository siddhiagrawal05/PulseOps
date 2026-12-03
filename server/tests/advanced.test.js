const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const net = require('net');
const tls = require('tls');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { app, request, setup, teardown, login, waitFor } = require('./helpers');
const { Incident, Service, Component, AuditLog, UptimeDaily, Maintenance } = require('../src/models');
const { bus, EVENTS } = require('../src/events/bus');
const { totp } = require('../src/utils/totp');
const { probeTcp, probeKeyword, probeSsl } = require('../src/services/probes');
const { rollup } = require('../src/services/rollup');

const auth = (token) => ({ Authorization: `Bearer ${token}` });
const PASSWORD = 'Pulse@123';

function listen(server) {
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
}

function opensslAvailable() {
  try {
    execFileSync('openssl', ['version'], { stdio: 'ignore' });
    return true;
  } catch (err) {
    return false;
  }
}

describe('PulseOps advanced features', () => {
  const tokens = {};

  before(async () => {
    await setup();
    tokens.admin = await login('admin@pulseops.dev');
    tokens.lead = await login('lead@pulseops.dev');
    tokens.engineer = await login('engineer@pulseops.dev');
    tokens.stakeholder = await login('stakeholder@pulseops.dev');
  });

  after(teardown);

  describe('security', () => {
    it('sends security headers', async () => {
      const res = await request(app).get('/api/health');
      assert.equal(res.headers['x-content-type-options'], 'nosniff');
      assert.equal(res.headers['x-frame-options'], 'DENY');
    });

    it('sets up, uses and disables two-factor authentication', async () => {
      const setupRes = await request(app).post('/api/auth/2fa/setup').set(auth(tokens.lead));
      assert.equal(setupRes.status, 200);
      assert.match(setupRes.body.data.qrCode, /^data:image\/png;base64,/);
      const { secret } = setupRes.body.data;

      const bad = await request(app).post('/api/auth/2fa/enable').set(auth(tokens.lead)).send({ code: '000000' });
      assert.equal(bad.status, 400);

      const enabled = await request(app)
        .post('/api/auth/2fa/enable')
        .set(auth(tokens.lead))
        .send({ code: totp(secret) });
      assert.equal(enabled.status, 200);
      assert.equal(enabled.body.data.recoveryCodes.length, 8);
      const [recovery] = enabled.body.data.recoveryCodes;

      const step1 = await request(app).post('/api/auth/login').send({ email: 'lead@pulseops.dev', password: PASSWORD });
      assert.equal(step1.body.data.twoFactorRequired, true);
      assert.equal(step1.body.data.accessToken, undefined);

      const wrong = await request(app)
        .post('/api/auth/2fa/verify')
        .send({ challengeToken: step1.body.data.challengeToken, code: '123456' });
      assert.equal(wrong.status, 401);

      const step2 = await request(app)
        .post('/api/auth/2fa/verify')
        .send({ challengeToken: step1.body.data.challengeToken, code: totp(secret) });
      assert.equal(step2.status, 200);
      assert.ok(step2.body.data.accessToken);

      const again = await request(app).post('/api/auth/login').send({ email: 'lead@pulseops.dev', password: PASSWORD });
      const viaRecovery = await request(app)
        .post('/api/auth/2fa/verify')
        .send({ challengeToken: again.body.data.challengeToken, code: recovery });
      assert.equal(viaRecovery.status, 200);
      assert.equal(viaRecovery.body.data.recoveryCodesLeft, 7);

      const reuse = await request(app).post('/api/auth/login').send({ email: 'lead@pulseops.dev', password: PASSWORD });
      const reused = await request(app)
        .post('/api/auth/2fa/verify')
        .send({ challengeToken: reuse.body.data.challengeToken, code: recovery });
      assert.equal(reused.status, 401);

      const disabled = await request(app)
        .post('/api/auth/2fa/disable')
        .set(auth(step2.body.data.accessToken))
        .send({ password: PASSWORD, code: totp(secret) });
      assert.equal(disabled.status, 200);
      tokens.lead = await login('lead@pulseops.dev');
    });

    it('locks an account after 5 failed attempts and lets an admin unlock it', async () => {
      for (let i = 0; i < 4; i += 1) {
        const res = await request(app).post('/api/auth/login').send({ email: 'engineer2@pulseops.dev', password: 'wrong-password' });
        assert.equal(res.status, 401);
      }
      const locked = await request(app).post('/api/auth/login').send({ email: 'engineer2@pulseops.dev', password: 'wrong-password' });
      assert.equal(locked.status, 423);
      const stillLocked = await request(app).post('/api/auth/login').send({ email: 'engineer2@pulseops.dev', password: PASSWORD });
      assert.equal(stillLocked.status, 423);

      const users = await request(app).get('/api/users?q=engineer2').set(auth(tokens.admin));
      const target = users.body.data[0];
      assert.equal(target.isLocked, true);
      await request(app).put(`/api/users/${target._id}`).set(auth(tokens.admin)).send({ unlock: true });
      const ok = await request(app).post('/api/auth/login').send({ email: 'engineer2@pulseops.dev', password: PASSWORD });
      assert.equal(ok.status, 200);
    });

    it('lists sessions and signs out other devices instantly', async () => {
      const laptop = await request(app)
        .post('/api/auth/login')
        .set('User-Agent', 'Mozilla/5.0 (Macintosh; Mac OS X) Chrome/120')
        .send({ email: 'engineer3@pulseops.dev', password: PASSWORD });
      const phone = await request(app)
        .post('/api/auth/login')
        .set('User-Agent', 'Mozilla/5.0 (iPhone) Safari/604')
        .send({ email: 'engineer3@pulseops.dev', password: PASSWORD });
      const laptopToken = laptop.body.data.accessToken;
      const phoneToken = phone.body.data.accessToken;

      const list = await request(app).get('/api/auth/sessions').set(auth(laptopToken));
      assert.equal(list.body.data.length, 2);
      assert.ok(list.body.data.some((s) => s.device === 'Chrome on macOS' && s.current));

      const revoke = await request(app).delete('/api/auth/sessions').set(auth(laptopToken));
      assert.equal(revoke.body.data.revoked, 1);
      const phoneAfter = await request(app).get('/api/auth/me').set(auth(phoneToken));
      assert.equal(phoneAfter.status, 401);
      const laptopAfter = await request(app).get('/api/auth/me').set(auth(laptopToken));
      assert.equal(laptopAfter.status, 200);
    });

    it('changes the password and signs out other sessions', async () => {
      const a = await request(app).post('/api/auth/login').send({ email: 'stakeholder@pulseops.dev', password: PASSWORD });
      const b = await request(app).post('/api/auth/login').send({ email: 'stakeholder@pulseops.dev', password: PASSWORD });
      const wrong = await request(app)
        .put('/api/auth/password')
        .set(auth(a.body.data.accessToken))
        .send({ currentPassword: 'nope-nope', newPassword: 'NewPass@123' });
      assert.equal(wrong.status, 400);
      const changed = await request(app)
        .put('/api/auth/password')
        .set(auth(a.body.data.accessToken))
        .send({ currentPassword: PASSWORD, newPassword: 'NewPass@123' });
      assert.equal(changed.status, 200);
      const other = await request(app).get('/api/auth/me').set(auth(b.body.data.accessToken));
      assert.equal(other.status, 401);
      const relogin = await request(app).post('/api/auth/login').send({ email: 'stakeholder@pulseops.dev', password: 'NewPass@123' });
      assert.equal(relogin.status, 200);
      tokens.stakeholder = relogin.body.data.accessToken;
    });
  });

  describe('monitoring check types', () => {
    it('TCP check detects open and closed ports', async () => {
      const server = net.createServer((socket) => socket.end());
      const port = await listen(server);
      const open = await probeTcp({ checkUrl: `tcp://127.0.0.1:${port}`, timeoutMs: 2000 });
      assert.equal(open.ok, true);
      server.close();
      const closed = await probeTcp({ checkUrl: `tcp://127.0.0.1:${port}`, timeoutMs: 2000 });
      assert.equal(closed.ok, false);
      assert.equal(closed.error, 'Connection refused');
    });

    it('keyword check fails when the page content is wrong', async () => {
      let body = '{"posts": 12}';
      const server = http.createServer((req, res) => res.end(body));
      const port = await listen(server);
      const component = { checkUrl: `http://127.0.0.1:${port}/`, keyword: 'posts', expectedStatus: 200, timeoutMs: 2000 };
      assert.equal((await probeKeyword(component)).ok, true);
      body = '<h1>Something went wrong</h1>';
      const failed = await probeKeyword(component);
      assert.equal(failed.ok, false);
      assert.match(failed.error, /Keyword "posts" not found/);
      server.close();
    });

    it('SSL check reads the certificate and flags untrusted ones', { skip: !opensslAvailable() && 'openssl not installed' }, async () => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pulseops-ssl-'));
      const key = path.join(dir, 'key.pem');
      const cert = path.join(dir, 'cert.pem');
      execFileSync(
        'openssl',
        ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '10', '-subj', '/CN=localhost'],
        { stdio: 'ignore' }
      );
      const server = tls.createServer({ key: fs.readFileSync(key), cert: fs.readFileSync(cert) }, (socket) => socket.end());
      const port = await listen(server);
      const result = await probeSsl({ checkUrl: `https://localhost:${port}`, timeoutMs: 3000, sslWarningDays: 14 });
      server.close();
      fs.rmSync(dir, { recursive: true, force: true });
      assert.equal(result.ok, false);
      assert.match(result.error, /not trusted/);
      assert.ok(result.ssl.daysLeft >= 9 && result.ssl.daysLeft <= 10);
    });

    it('heartbeat failure opens an incident and an ok ping recovers it', async () => {
      const fail = await request(app).post('/api/heartbeat/hb_demo_backup_job').send({ status: 'fail', message: 'disk full' });
      assert.equal(fail.status, 200);
      assert.equal(fail.body.data.status, 'down');
      const jobs = await Service.findOne({ name: 'Nightly Jobs' });
      const incident = await waitFor(() => Incident.findOne({ service: jobs._id, status: { $ne: 'resolved' } }));
      assert.match(incident.description, /disk full/);

      const ok = await request(app).get('/api/heartbeat/hb_demo_backup_job');
      assert.equal(ok.body.data.status, 'operational');
      const unknown = await request(app).get('/api/heartbeat/does-not-exist');
      assert.equal(unknown.status, 404);
    });

    it('validates check-type specific fields', async () => {
      const pixelgram = await Service.findOne({ slug: 'pixelgram' });
      const missingKeyword = await request(app)
        .post(`/api/services/${pixelgram._id}/components`)
        .set(auth(tokens.admin))
        .send({ name: 'Search', type: 'keyword', checkUrl: 'http://localhost:4000/api/feed' });
      assert.equal(missingKeyword.status, 400);
      const heartbeat = await request(app)
        .post(`/api/services/${pixelgram._id}/components`)
        .set(auth(tokens.admin))
        .send({ name: 'Cleanup Job', type: 'heartbeat', intervalSeconds: 60 });
      assert.equal(heartbeat.status, 201);
      assert.match(heartbeat.body.data.heartbeatToken, /^hb_/);
    });
  });

  describe('database features', () => {
    it('rolls up checks with $merge without creating duplicates', async () => {
      const before = await UptimeDaily.countDocuments();
      await rollup({ days: 8 });
      await rollup({ days: 8 });
      assert.equal(await UptimeDaily.countDocuments(), before);
    });

    it('computes SLO and error budget per service', async () => {
      const res = await request(app).get('/api/analytics/slo?days=30').set(auth(tokens.stakeholder));
      assert.equal(res.status, 200);
      const payflow = res.body.data.services.find((s) => s.name === 'PayFlow API');
      assert.equal(payflow.target, 99.95);
      assert.ok(payflow.availability > 99 && payflow.availability < 100);
      assert.ok(['healthy', 'at_risk', 'exhausted'].includes(payflow.budgetStatus));
    });

    it('computes p50/p95/p99 latency with $percentile', async () => {
      const pixelgram = await Service.findOne({ slug: 'pixelgram' });
      const res = await request(app).get(`/api/analytics/services/${pixelgram._id}/latency?hours=24`).set(auth(tokens.engineer));
      assert.equal(res.status, 200);
      assert.ok(res.body.data.points.length > 10);
      const point = res.body.data.points[0];
      assert.ok(point.p50 <= point.p95 && point.p95 <= point.p99);
    });

    it('suppresses paging during planned maintenance', async () => {
      const pixelgram = await Service.findOne({ slug: 'pixelgram' });
      const res = await request(app)
        .post('/api/maintenance')
        .set(auth(tokens.lead))
        .send({
          serviceId: String(pixelgram._id),
          title: 'Kernel upgrade on feed servers',
          startsAt: new Date(Date.now() - 60000).toISOString(),
          endsAt: new Date(Date.now() + 3600000).toISOString(),
        });
      assert.equal(res.status, 201);
      assert.equal(res.body.data.status, 'in_progress');

      const feed = await Component.findOne({ service: pixelgram._id, name: 'Feed' });
      bus.emit(EVENTS.COMPONENT_DOWN, { component: feed, error: 'Connection refused' });
      await waitFor(() => AuditLog.findOne({ action: 'maintenance.suppressed', service: pixelgram._id }));
      assert.equal(await Incident.countDocuments({ service: pixelgram._id, status: { $ne: 'resolved' } }), 0);

      const status = await request(app).get('/api/public/services/pixelgram');
      assert.equal(status.body.data.inMaintenance, true);

      const ended = await request(app).delete(`/api/maintenance/${res.body.data._id}`).set(auth(tokens.lead));
      assert.equal(ended.body.data.status, 'completed');
      assert.equal(await Maintenance.findActive(pixelgram._id), null);
    });

    it('returns live sparkline data with $topN', async () => {
      const res = await request(app).get('/api/services').set(auth(tokens.engineer));
      const pixelgram = res.body.data.find((s) => s.slug === 'pixelgram');
      assert.ok(Array.isArray(pixelgram.components[0].recentChecks));
    });
  });

  describe('AI features', () => {
    it('finds similar past incidents', async () => {
      const pixelgram = await Service.findOne({ slug: 'pixelgram' });
      const created = await request(app)
        .post('/api/incidents')
        .set(auth(tokens.lead))
        .send({ serviceId: String(pixelgram._id), title: 'Login is down on PixelGram again', severity: 'SEV2' });
      const similar = await request(app).get(`/api/incidents/${created.body.data._id}/similar`).set(auth(tokens.engineer));
      assert.equal(similar.status, 200);
      assert.ok(similar.body.data.length > 0);
      assert.ok(similar.body.data.some((s) => /Login/.test(s.title)));

      const steps = await request(app).post(`/api/incidents/${created.body.data._id}/suggestions`).set(auth(tokens.engineer));
      assert.equal(steps.status, 200);
      assert.ok(steps.body.data.steps.length >= 3);
    });

    it('answers questions about live data', async () => {
      const onCall = await request(app)
        .post('/api/assistant/ask')
        .set(auth(tokens.stakeholder))
        .send({ question: 'Who is on call right now?' });
      assert.equal(onCall.status, 200);
      assert.match(onCall.body.data.answer, /Kabir Singh/);
      const open = await request(app)
        .post('/api/assistant/ask')
        .set(auth(tokens.stakeholder))
        .send({ question: 'What is broken right now?' });
      assert.match(open.body.data.answer, /open incident/);
      const invalid = await request(app).post('/api/assistant/ask').set(auth(tokens.stakeholder)).send({ question: '' });
      assert.equal(invalid.status, 400);
    });
  });

  describe('real-time support endpoints', () => {
    it('serves the incident activity feed to every role', async () => {
      const res = await request(app).get('/api/assistant/activity?limit=5').set(auth(tokens.stakeholder));
      assert.equal(res.status, 200);
      assert.equal(res.body.data.length, 5);
      assert.ok(res.body.data[0].incident.code);
    });
  });

  describe('chaos lab', () => {
    let fake;
    const calls = [];

    before(async () => {
      fake = http.createServer((req, res) => {
        const chunks = [];
        req.on('data', (c) => chunks.push(c));
        req.on('end', () => {
          calls.push({
            method: req.method,
            url: req.url,
            token: req.headers['x-heal-token'],
            body: chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : null,
          });
          res.writeHead(200, { 'Content-Type': 'application/json' });
          if (req.url === '/status') {
            res.end(JSON.stringify({ services: [{ name: 'pixelgram', running: true, components: [] }], backupJob: { enabled: true } }));
          } else {
            res.end(JSON.stringify({ message: 'ok' }));
          }
        });
      });
      await new Promise((resolve) => fake.listen(4199, '127.0.0.1', resolve));
    });

    after(() => new Promise((resolve) => fake.close(resolve)));

    it('is only open to admins and team leads', async () => {
      const blocked = await request(app).get('/api/chaos').set(auth(tokens.engineer));
      assert.equal(blocked.status, 403);
      const res = await request(app).get('/api/chaos').set(auth(tokens.lead));
      assert.equal(res.status, 200);
      assert.equal(res.body.data.reachable, true);
      assert.ok(res.body.data.scenarios.length >= 8);
    });

    it('sends the crash to the demo supervisor with the shared token and records it', async () => {
      const res = await request(app).post('/api/chaos/run').set(auth(tokens.admin)).send({ scenario: 'crash-hard', service: 'payflow' });
      assert.equal(res.status, 200);
      const call = calls.find((c) => c.url === '/crash');
      assert.equal(call.token, 'test-heal-token');
      assert.deepEqual(call.body, { service: 'payflow', hard: true });
      const entry = await AuditLog.findOne({ action: 'chaos.crash-hard' });
      assert.match(entry.message, /PayFlow API was hard-crashed/);
    });

    it('rejects unknown scenarios and bad components', async () => {
      const unknown = await request(app).post('/api/chaos/run').set(auth(tokens.admin)).send({ scenario: 'delete-prod' });
      assert.equal(unknown.status, 400);
      const bad = await request(app)
        .post('/api/chaos/run')
        .set(auth(tokens.admin))
        .send({ scenario: 'component', component: 'nope', state: 'down' });
      assert.equal(bad.status, 400);
    });

    it('simulates a user report spike that opens an incident', async () => {
      const started = new Date();
      const res = await request(app).post('/api/chaos/run').set(auth(tokens.admin)).send({ scenario: 'reports', service: 'pixelgram' });
      assert.equal(res.status, 200);
      const reacted = await waitFor(async () => {
        const incident = await Incident.findOne({ source: 'user_reports', createdAt: { $gte: started } });
        const note = await AuditLog.findOne({ action: { $in: ['reports.spike', 'maintenance.suppressed'] }, createdAt: { $gte: started } });
        return incident || note;
      });
      assert.ok(reacted);
    });
  });
});
