const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { app, request, setup, teardown, login, waitFor, DEMO_API_KEY } = require('./helpers');
const { Incident, AuditLog, Service } = require('../src/models');

const auth = (token) => ({ Authorization: `Bearer ${token}` });

describe('PulseOps API', () => {
  const tokens = {};
  let pixelgram;

  before(async () => {
    await setup();
    tokens.admin = await login('admin@pulseops.dev');
    tokens.lead = await login('lead@pulseops.dev');
    tokens.engineer = await login('engineer@pulseops.dev');
    tokens.stakeholder = await login('stakeholder@pulseops.dev');
    pixelgram = await Service.findOne({ slug: 'pixelgram' });
  });

  after(teardown);

  describe('health and basics', () => {
    it('reports health without authentication', async () => {
      const res = await request(app).get('/api/health');
      assert.equal(res.status, 200);
      assert.equal(res.body.data.status, 'ok');
      assert.equal(res.body.data.database, 'connected');
    });

    it('returns 404 JSON for unknown routes', async () => {
      const res = await request(app).get('/api/does-not-exist');
      assert.equal(res.status, 404);
      assert.equal(res.body.success, false);
    });

    it('rejects malformed ids with 400', async () => {
      const res = await request(app).get('/api/incidents/not-an-id').set(auth(tokens.admin));
      assert.equal(res.status, 400);
    });
  });

  describe('authentication', () => {
    it('rejects a wrong password', async () => {
      const res = await request(app).post('/api/auth/login').send({ email: 'admin@pulseops.dev', password: 'wrong-password' });
      assert.equal(res.status, 401);
    });

    it('validates the login body', async () => {
      const res = await request(app).post('/api/auth/login').send({ email: 'not-an-email' });
      assert.equal(res.status, 400);
      assert.ok(res.body.errors.some((e) => e.field === 'password'));
    });

    it('blocks self sign-up unless an admin turns it on', async () => {
      process.env.ALLOW_REGISTRATION = 'false';
      const config = await request(app).get('/api/auth/config');
      assert.equal(config.body.data.registrationEnabled, false);
      const blocked = await request(app)
        .post('/api/auth/register')
        .send({ name: 'Outsider', email: 'outsider@example.com', password: 'Password@1' });
      assert.equal(blocked.status, 403);
    });

    it('forces admin-created users to change their temporary password', async () => {
      const created = await request(app)
        .post('/api/users')
        .set(auth(tokens.admin))
        .send({ name: 'New Engineer', email: 'new.engineer@pulseops.dev', password: 'Temp@1234', role: 'engineer' });
      assert.equal(created.status, 201);
      assert.equal(created.body.data.mustChangePassword, true);

      const loginRes = await request(app).post('/api/auth/login').send({ email: 'new.engineer@pulseops.dev', password: 'Temp@1234' });
      const token = loginRes.body.data.accessToken;
      assert.equal(loginRes.body.data.user.mustChangePassword, true);

      const blocked = await request(app).get('/api/incidents').set(auth(token));
      assert.equal(blocked.status, 403);
      assert.equal(blocked.body.errors[0].message, 'PASSWORD_CHANGE_REQUIRED');

      const changed = await request(app)
        .put('/api/auth/password')
        .set(auth(token))
        .send({ currentPassword: 'Temp@1234', newPassword: 'Mine@5678' });
      assert.equal(changed.status, 200);
      const allowed = await request(app).get('/api/incidents').set(auth(token));
      assert.equal(allowed.status, 200);
    });

    it('registers new users as stakeholders even if they ask for admin', async () => {
      process.env.ALLOW_REGISTRATION = 'true';
      const res = await request(app)
        .post('/api/auth/register')
        .send({ name: 'New Person', email: 'new.person@example.com', password: 'Password@1', role: 'admin' });
      assert.equal(res.status, 201);
      assert.equal(res.body.data.role, 'stakeholder');
      assert.equal(res.body.data.password, undefined);
    });

    it('rotates refresh tokens and blocks reuse of an old one', async () => {
      const agent = request.agent(app);
      const loginRes = await agent.post('/api/auth/login').send({ email: 'engineer2@pulseops.dev', password: 'Pulse@123' });
      const oldCookie = loginRes.headers['set-cookie'][0].split(';')[0];

      const first = await agent.post('/api/auth/refresh');
      assert.equal(first.status, 200);
      assert.ok(first.body.data.accessToken);

      const reuse = await request(app).post('/api/auth/refresh').set('Cookie', oldCookie);
      assert.equal(reuse.status, 401);
    });

    it('returns the current user from /me', async () => {
      const res = await request(app).get('/api/auth/me').set(auth(tokens.engineer));
      assert.equal(res.status, 200);
      assert.equal(res.body.data.email, 'engineer@pulseops.dev');
    });
  });

  describe('role-based access control', () => {
    it('requires a token for protected routes', async () => {
      const res = await request(app).get('/api/incidents');
      assert.equal(res.status, 401);
    });

    it('blocks engineers from managing users', async () => {
      const res = await request(app).get('/api/users').set(auth(tokens.engineer));
      assert.equal(res.status, 403);
    });

    it('blocks engineers from creating services', async () => {
      const res = await request(app).post('/api/services').set(auth(tokens.engineer)).send({ name: 'Nope', team: pixelgram.team });
      assert.equal(res.status, 403);
    });

    it('blocks leads from the audit log but allows admins', async () => {
      const lead = await request(app).get('/api/audit-logs').set(auth(tokens.lead));
      assert.equal(lead.status, 403);
      const admin = await request(app).get('/api/audit-logs').set(auth(tokens.admin));
      assert.equal(admin.status, 200);
      assert.ok(admin.body.data.total > 0);
    });
  });

  describe('incident lifecycle', () => {
    let incidentId;

    it('lets a lead declare an incident and pages the on-call engineer', async () => {
      const res = await request(app)
        .post('/api/incidents')
        .set(auth(tokens.lead))
        .send({ serviceId: String(pixelgram._id), title: 'Uploads failing for some users', severity: 'SEV2' });
      assert.equal(res.status, 201);
      assert.equal(res.body.data.source, 'manual');
      incidentId = res.body.data._id;

      const paged = await waitFor(async () => {
        const incident = await Incident.findById(incidentId).populate('assignedTo', 'email');
        return incident.assignedTo ? incident : null;
      });
      assert.equal(paged.assignedTo.email, 'engineer@pulseops.dev');
      assert.ok(paged.nextEscalationAt instanceof Date);
    });

    it('does not let a stakeholder acknowledge', async () => {
      const res = await request(app).put(`/api/incidents/${incidentId}/acknowledge`).set(auth(tokens.stakeholder));
      assert.equal(res.status, 403);
    });

    it('lets the engineer acknowledge and stops escalation', async () => {
      const res = await request(app).put(`/api/incidents/${incidentId}/acknowledge`).set(auth(tokens.engineer));
      assert.equal(res.status, 200);
      assert.equal(res.body.data.status, 'acknowledged');
      assert.equal(res.body.data.nextEscalationAt, null);
    });

    it('refuses to acknowledge twice', async () => {
      const res = await request(app).put(`/api/incidents/${incidentId}/acknowledge`).set(auth(tokens.engineer));
      assert.equal(res.status, 409);
    });

    it('stores war-room chat messages', async () => {
      const res = await request(app)
        .post(`/api/incidents/${incidentId}/messages`)
        .set(auth(tokens.engineer))
        .send({ text: 'Checking the upload workers now' });
      assert.equal(res.status, 201);
      const list = await request(app).get(`/api/incidents/${incidentId}/messages`).set(auth(tokens.stakeholder));
      assert.equal(list.body.data.length, 1);
    });

    it('refuses a postmortem before the incident is resolved', async () => {
      const res = await request(app).post(`/api/incidents/${incidentId}/postmortem`).set(auth(tokens.lead));
      assert.equal(res.status, 409);
    });

    it('resolves the incident and generates a postmortem', async () => {
      const resolved = await request(app)
        .put(`/api/incidents/${incidentId}/resolve`)
        .set(auth(tokens.engineer))
        .send({ note: 'Restarted upload workers' });
      assert.equal(resolved.status, 200);
      assert.equal(resolved.body.data.status, 'resolved');

      const postmortem = await request(app).post(`/api/incidents/${incidentId}/postmortem`).set(auth(tokens.lead));
      assert.equal(postmortem.status, 200);
      assert.ok(postmortem.body.data.summary);
      assert.ok(postmortem.body.data.actionItems.length >= 2);
    });

    it('records every step in the timeline', async () => {
      const res = await request(app).get(`/api/incidents/${incidentId}`).set(auth(tokens.stakeholder));
      const actions = res.body.data.timeline.map((e) => e.action);
      ['incident.created', 'incident.paged', 'incident.acknowledged', 'incident.resolved', 'incident.postmortem_generated'].forEach((a) =>
        assert.ok(actions.includes(a), `missing ${a}`)
      );
    });
  });

  describe('integrations (API key)', () => {
    it('rejects a missing or wrong API key', async () => {
      const missing = await request(app).post('/api/integrations/alerts').send({ title: 'Checkout errors' });
      assert.equal(missing.status, 401);
      const wrong = await request(app).post('/api/integrations/alerts').set('x-api-key', 'wrong').send({ title: 'Checkout errors' });
      assert.equal(wrong.status, 401);
    });

    it('opens an incident and classifies severity, then groups duplicates', async () => {
      const first = await request(app)
        .post('/api/integrations/alerts')
        .set('x-api-key', DEMO_API_KEY)
        .send({ title: 'Checkout outage for all users', component: 'Checkout', externalRef: 'ext-1' });
      assert.equal(first.status, 201);
      assert.equal(first.body.data.severity, 'SEV1');

      const duplicate = await request(app)
        .post('/api/integrations/alerts')
        .set('x-api-key', DEMO_API_KEY)
        .send({ title: 'Checkout outage for all users', externalRef: 'ext-1' });
      assert.equal(duplicate.status, 200);
      assert.equal(duplicate.body.data.deduplicated, true);
    });
  });

  describe('public status page', () => {
    it('serves status without authentication', async () => {
      const res = await request(app).get('/api/public/status');
      assert.equal(res.status, 200);
      assert.ok(res.body.data.services.some((s) => s.slug === 'pixelgram'));
    });

    it('returns 90 days of uptime history', async () => {
      const res = await request(app).get('/api/public/services/pixelgram/history');
      assert.equal(res.status, 200);
      assert.equal(res.body.data.bars.length, 90);
    });

    it('opens an incident when user reports spike, then rate limits', async () => {
      for (let i = 0; i < 3; i += 1) {
        const res = await request(app).post('/api/public/services/pixelgram/reports').send({});
        assert.equal(res.status, 201);
      }
      const incident = await waitFor(() =>
        Incident.findOne({ service: pixelgram._id, source: 'user_reports', status: { $ne: 'resolved' } })
      );
      assert.equal(incident.severity, 'SEV3');

      await request(app).post('/api/public/services/pixelgram/reports').send({});
      await request(app).post('/api/public/services/pixelgram/reports').send({});
      const limited = await request(app).post('/api/public/services/pixelgram/reports').send({});
      assert.equal(limited.status, 429);
    });

    it('validates subscriber emails', async () => {
      const res = await request(app).post('/api/public/services/pixelgram/subscribe').send({ email: 'nope' });
      assert.equal(res.status, 400);
    });
  });

  describe('analytics and audit', () => {
    it('computes MTTA and MTTR with aggregation', async () => {
      const res = await request(app).get('/api/analytics/overview?days=30').set(auth(tokens.stakeholder));
      assert.equal(res.status, 200);
      assert.ok(res.body.data.totals.total > 0);
      assert.ok(res.body.data.totals.mttrMs > 0);
      assert.equal(res.body.data.perDay.length, 30);
    });

    it('keeps the audit log immutable', async () => {
      await assert.rejects(() => AuditLog.updateOne({}, { message: 'tampered' }), /immutable/);
      await assert.rejects(() => AuditLog.deleteMany({}), /immutable/);
    });
  });
});
