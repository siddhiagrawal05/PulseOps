const mongoose = require('mongoose');
const models = require('../src/models');
const { hashApiKey, keyPrefix } = require('../src/utils/apiKeys');

const { User, Team, Service, Component, CheckResult, Incident, AuditLog, EscalationPolicy, Counter, UptimeDaily, Maintenance } = models;
const { rollup, dayString } = require('../src/services/rollup');

const DEMO_PASSWORD = 'Pulse@123';
const DEMO_API_KEY = 'po_demo_payflow_key_change_me';
const DEMO_HEARTBEAT_TOKEN = 'hb_demo_backup_job';
const PIXELGRAM_URL = process.env.DEMO_PIXELGRAM_URL || 'http://localhost:4000';
const PAYFLOW_URL = process.env.DEMO_PAYFLOW_URL || 'http://localhost:4001';
const SUPERVISOR_URL = process.env.DEMO_SUPERVISOR_URL || 'http://localhost:4100';

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;

const DEMO_USERS = [
  { key: 'admin', name: 'Aarav Mehta', email: 'admin@pulseops.dev', role: 'admin' },
  { key: 'lead', name: 'Riya Sharma', email: 'lead@pulseops.dev', role: 'lead', team: 'platform' },
  { key: 'engineer', name: 'Kabir Singh', email: 'engineer@pulseops.dev', role: 'engineer', team: 'platform' },
  { key: 'engineer2', name: 'Ananya Iyer', email: 'engineer2@pulseops.dev', role: 'engineer', team: 'platform' },
  { key: 'lead2', name: 'Vikram Rao', email: 'lead2@pulseops.dev', role: 'lead', team: 'payments' },
  { key: 'engineer3', name: 'Meera Nair', email: 'engineer3@pulseops.dev', role: 'engineer', team: 'payments' },
  { key: 'stakeholder', name: 'Neha Kapoor', email: 'stakeholder@pulseops.dev', role: 'stakeholder' },
];

async function resetDatabase() {
  await mongoose.connection.dropDatabase();
  await Promise.all(Object.values(models).map((model) => model.syncIndexes()));
}

async function createPeopleAndTeams() {
  const platform = await Team.create({ name: 'Platform', description: 'Owns PixelGram: login, feed, stories and messaging' });
  const payments = await Team.create({ name: 'Payments', description: 'Owns the PayFlow payments API' });
  const teams = { platform, payments };

  const users = {};
  for (const demo of DEMO_USERS) {
    users[demo.key] = await User.create({
      name: demo.name,
      email: demo.email,
      password: DEMO_PASSWORD,
      role: demo.role,
      team: demo.team ? teams[demo.team]._id : null,
    });
  }

  platform.lead = users.lead._id;
  platform.onCallRotation = [users.engineer._id, users.engineer2._id];
  await platform.save();

  payments.lead = users.lead2._id;
  payments.onCallRotation = [users.engineer3._id];
  await payments.save();

  await EscalationPolicy.create([
    {
      team: platform._id,
      levels: [
        { target: 'on_call', waitSeconds: 45 },
        { target: 'team_lead', waitSeconds: 60 },
        { target: 'admin', waitSeconds: 60 },
      ],
    },
    {
      team: payments._id,
      levels: [
        { target: 'on_call', waitSeconds: 60 },
        { target: 'team_lead', waitSeconds: 90 },
        { target: 'admin', waitSeconds: 90 },
      ],
    },
  ]);

  return { users, teams };
}

async function createServices(teams) {
  const pixelgram = await Service.create({
    name: 'PixelGram',
    description: 'Photo sharing app: login, feed, stories and direct messages',
    team: teams.platform._id,
    isPublic: true,
    autoHeal: { enabled: true, healUrl: `${SUPERVISOR_URL}/restart/pixelgram`, maxAttempts: 2, waitSeconds: 15 },
    reportThreshold: 3,
    reportWindowMinutes: 5,
    sloTarget: 99.9,
  });

  const payflow = await Service.create({
    name: 'PayFlow API',
    description: 'Payments API used for checkout and refunds',
    team: teams.payments._id,
    isPublic: true,
    autoHeal: { enabled: false, healUrl: `${SUPERVISOR_URL}/restart/payflow`, maxAttempts: 2, waitSeconds: 15 },
    apiKeyHash: hashApiKey(DEMO_API_KEY),
    apiKeyPrefix: keyPrefix(DEMO_API_KEY),
    reportThreshold: 5,
    reportWindowMinutes: 5,
    sloTarget: 99.95,
  });

  const jobs = await Service.create({
    name: 'Nightly Jobs',
    description: 'Scheduled background jobs: database backups and report generation',
    team: teams.platform._id,
    isPublic: false,
    autoHeal: { enabled: false },
    reportThreshold: 5,
    sloTarget: 99.5,
  });

  const check = { intervalSeconds: 10, timeoutMs: 3000, degradedThresholdMs: 1500, failureThreshold: 2 };
  const pixelComponents = await Component.create(
    [
      { name: 'Login', path: 'login' },
      { name: 'Feed', path: 'feed', type: 'keyword', keyword: 'posts' },
      { name: 'Stories', path: 'stories' },
      { name: 'Direct Messages', path: 'dms' },
    ].map((c) => ({
      ...check,
      service: pixelgram._id,
      name: c.name,
      type: c.type || 'http',
      keyword: c.keyword || '',
      checkUrl: `${PIXELGRAM_URL}/api/${c.path}`,
    }))
  );
  const payComponents = await Component.create(
    [
      { name: 'Checkout', path: 'checkout' },
      { name: 'Refunds', path: 'refunds' },
    ].map((c) => ({ ...check, service: payflow._id, name: c.name, checkUrl: `${PAYFLOW_URL}/api/${c.path}` }))
  );
  const payflowUrl = new URL(PAYFLOW_URL);
  payComponents.push(
    await Component.create({
      ...check,
      service: payflow._id,
      name: 'Gateway Port',
      type: 'tcp',
      checkUrl: `tcp://${payflowUrl.hostname}:${payflowUrl.port}`,
    })
  );
  const jobComponents = [
    await Component.create({
      service: jobs._id,
      name: 'Database Backup',
      type: 'heartbeat',
      heartbeatToken: DEMO_HEARTBEAT_TOKEN,
      intervalSeconds: 30,
      graceSeconds: 15,
      failureThreshold: 1,
      timeoutMs: 3000,
    }),
  ];

  const byName = (list) => Object.fromEntries(list.map((c) => [c.name, c]));
  return {
    pixelgram,
    payflow,
    jobs,
    components: { pixelgram: byName(pixelComponents), payflow: byName(payComponents), jobs: byName(jobComponents) },
  };
}

function historyPlan({ users, services }) {
  const { pixelgram, payflow, components } = services;
  const px = components.pixelgram;
  const pf = components.payflow;
  return [
    {
      daysAgo: 77,
      service: pixelgram,
      comps: [px['Direct Messages']],
      severity: 'SEV1',
      source: 'monitor',
      title: 'Direct Messages is down on PixelGram',
      description: 'Health check for Direct Messages failed: Connection refused',
      ack: { by: users.engineer, after: 2 },
      resolve: { by: users.engineer, after: 95, note: 'Database connection pool exhausted. Increased pool size and restarted workers.' },
      team: 'platform',
    },
    {
      daysAgo: 63,
      service: payflow,
      comps: [pf.Refunds],
      severity: 'SEV3',
      source: 'api',
      title: 'Refund webhooks delayed',
      description: 'Refund confirmation webhooks are arriving 10+ minutes late',
      ack: { by: users.engineer3, after: 10 },
      resolve: { by: users.engineer3, after: 60, note: 'Cleared stuck webhook retry queue.' },
      team: 'payments',
    },
    {
      daysAgo: 45,
      service: pixelgram,
      comps: [px.Login],
      severity: 'SEV2',
      source: 'monitor',
      title: 'Login is down on PixelGram',
      description: 'Health check for Login failed: Expected HTTP 200 but got 503',
      ack: { by: users.engineer2, after: 5 },
      resolve: { by: users.engineer2, after: 20, note: 'Auth service ran out of memory. Raised memory limit.' },
      team: 'platform',
    },
    {
      daysAgo: 28,
      service: payflow,
      comps: [pf.Checkout],
      severity: 'SEV2',
      source: 'api',
      title: 'Checkout error rate above 5%',
      description: 'Payment gateway returning intermittent 502 errors',
      ack: { by: users.engineer3, after: 2 },
      resolve: { by: users.engineer3, after: 15, note: 'Gateway provider fixed an upstream issue.' },
      team: 'payments',
    },
    {
      daysAgo: 24,
      service: pixelgram,
      comps: [px.Feed],
      severity: 'SEV2',
      source: 'monitor',
      title: 'Feed is down on PixelGram',
      description: 'Health check for Feed failed: Timed out after 3000ms',
      escalated: true,
      ack: { by: users.lead, after: 9 },
      resolve: { by: users.lead, after: 35, note: 'Slow database query after an index was dropped. Index recreated.' },
      team: 'platform',
    },
    {
      daysAgo: 19,
      service: pixelgram,
      comps: [px.Stories],
      severity: 'SEV3',
      source: 'monitor',
      title: 'Stories is down on PixelGram',
      description: 'Health check for Stories failed: Connection reset by server',
      autoHealed: 50,
      team: 'platform',
    },
    {
      daysAgo: 15,
      service: payflow,
      comps: [pf.Refunds],
      severity: 'SEV3',
      source: 'manual',
      title: 'Refunds dashboard showing wrong currency',
      description: 'Some refunds show USD instead of INR in the dashboard',
      ack: { by: users.lead2, after: 1 },
      resolve: { by: users.engineer3, after: 180, note: 'Fixed currency formatting bug and redeployed.' },
      team: 'payments',
    },
    {
      daysAgo: 12,
      service: pixelgram,
      comps: [px.Login],
      severity: 'SEV1',
      source: 'monitor',
      title: 'Login is down on PixelGram',
      description: 'Health check for Login failed: Connection refused',
      healFailed: true,
      ack: { by: users.engineer, after: 4 },
      resolve: { by: users.engineer, after: 18, note: 'Expired TLS certificate on the auth service. Rotated the certificate.' },
      team: 'platform',
    },
    {
      daysAgo: 8,
      service: pixelgram,
      comps: [px['Direct Messages']],
      severity: 'SEV2',
      source: 'user_reports',
      title: 'Users are reporting problems with PixelGram',
      description: '6 user reports in the last 5 minutes, but health checks have not detected a failure yet.',
      ack: { by: users.engineer, after: 6 },
      resolve: { by: users.engineer, after: 25, note: 'Message queue consumer was stuck. Restarted it.' },
      team: 'platform',
    },
    {
      daysAgo: 5,
      service: payflow,
      comps: [pf.Checkout],
      severity: 'SEV1',
      source: 'api',
      title: 'Checkout failing for all card payments',
      description: 'Card payments failing with 500 after deploy v2.14.1',
      ack: { by: users.engineer3, after: 3 },
      resolve: { by: users.engineer3, after: 42, note: 'Rolled back faulty deploy v2.14.1.' },
      team: 'payments',
      postmortem: true,
    },
    {
      daysAgo: 2,
      service: pixelgram,
      comps: [px.Feed],
      severity: 'SEV2',
      source: 'monitor',
      title: 'Feed is down on PixelGram',
      description: 'Health check for Feed failed: Connection refused',
      autoHealed: 85,
      team: 'platform',
    },
  ];
}

async function createHistory(context) {
  const plan = historyPlan(context);
  const { users, teams } = context;
  const incidents = [];
  const logs = [];
  const now = Date.now();

  plan.forEach((item, index) => {
    const id = new mongoose.Types.ObjectId();
    const triggeredAt = new Date(now - item.daysAgo * DAY - (index % 5) * 37 * MINUTE);
    const at = (minutes) => new Date(triggeredAt.getTime() + minutes * MINUTE);
    const team = teams[item.team];
    const onCall = item.team === 'platform' ? users.engineer : users.engineer3;
    const lead = item.team === 'platform' ? users.lead : users.lead2;
    const log = (minutes, action, message, actor = null, actorLabel = 'system') =>
      logs.push({
        incident: id,
        service: item.service._id,
        action,
        actor: actor ? actor._id : null,
        actorLabel: actor ? actor.name : actorLabel,
        message,
        meta: {},
        createdAt: at(minutes),
      });

    const doc = {
      _id: id,
      code: `INC-${1001 + index}`,
      title: item.title,
      description: item.description,
      service: item.service._id,
      components: item.comps.map((c) => c._id),
      team: team._id,
      severity: item.severity,
      source: item.source,
      status: 'resolved',
      escalationLevel: item.escalated ? 1 : 0,
      nextEscalationAt: null,
      triggeredAt,
      autoHeal: { attempts: 0 },
      publicMessage: { text: '' },
      externalRef: null,
      createdAt: triggeredAt,
      updatedAt: triggeredAt,
    };

    log(
      0,
      'incident.created',
      `${doc.code} opened as ${item.severity} by ${item.source.replace('_', ' ')}: ${item.title}`,
      null,
      item.source === 'manual' ? lead.name : item.source.replace('_', '-')
    );

    if (item.autoHealed) {
      const minutes = item.autoHealed / 60;
      doc.autoHeal = { attempts: 1, startedAt: at(0.05), lastAttemptAt: at(0.05) };
      doc.assignedTo = null;
      doc.resolvedAt = at(minutes);
      doc.resolution = 'auto_healed';
      doc.resolutionNote = `Auto-healed in ${item.autoHealed}s after 1 restart. No human action needed.`;
      log(0.05, 'heal.attempt', `Auto-heal attempt 1/2: sending restart command to ${item.service.name}`, null, 'auto-heal');
      log(0.1, 'heal.accepted', 'Restart accepted. Waiting up to 15s for health checks to recover', null, 'auto-heal');
      log(minutes, 'incident.auto_healed', doc.resolutionNote, null, 'auto-heal');
    } else {
      if (item.healFailed) {
        doc.autoHeal = { attempts: 2, startedAt: at(0.05), lastAttemptAt: at(0.2) };
        log(0.05, 'heal.attempt', `Auto-heal attempt 1/2: sending restart command to ${item.service.name}`, null, 'auto-heal');
        log(0.08, 'heal.error', 'Restart attempt 1 failed: Restart failed: service crashes on boot', null, 'auto-heal');
        log(0.2, 'heal.attempt', `Auto-heal attempt 2/2: sending restart command to ${item.service.name}`, null, 'auto-heal');
        log(0.25, 'heal.failed', 'Auto-heal gave up after 2 attempts. Paging a human.', null, 'auto-heal');
      }
      log(0.3, 'incident.paged', `Paged ${onCall.name} (on-call engineer)`, null, 'escalation-engine');
      if (item.escalated) log(1.1, 'incident.escalated', `Escalated to ${lead.name} (team lead)`, null, 'escalation-engine');
      doc.acknowledgedAt = at(item.ack.after);
      doc.acknowledgedBy = item.ack.by._id;
      doc.assignedTo = item.ack.by._id;
      doc.resolvedAt = at(item.resolve.after);
      doc.resolvedBy = item.resolve.by._id;
      doc.resolution = 'manual';
      doc.resolutionNote = item.resolve.note;
      log(item.ack.after, 'incident.acknowledged', `${item.ack.by.name} acknowledged the incident. Escalation stopped.`, item.ack.by);
      log(item.resolve.after, 'incident.resolved', `${item.resolve.by.name} resolved the incident: ${item.resolve.note}`, item.resolve.by);
    }

    if (item.postmortem) {
      doc.postmortem = {
        summary:
          'Card payments on PayFlow API failed for 42 minutes after deploy v2.14.1 introduced a bug in the card tokenisation step. The deploy was rolled back and payments recovered.',
        impact: 'Critical: all card checkouts failed during the incident. UPI and wallet payments were not affected.',
        rootCause:
          'A change in deploy v2.14.1 sent an empty merchant id to the card tokenisation service, which rejected every request with HTTP 500.',
        timeline: [
          `${doc.triggeredAt.toISOString().slice(11, 19)} UTC - Alert received from PayFlow API`,
          'On-call engineer paged and acknowledged within 3 minutes',
          'Error traced to deploy v2.14.1',
          'Rollback completed and checkout recovered at minute 42',
        ],
        actionItems: [
          'Add a contract test for the tokenisation request payload',
          'Enable canary deploys for the checkout service',
          'Alert on checkout error rate above 2% for 2 minutes',
        ],
        generatedBy: 'rules-engine',
        generatedAt: at(60),
      };
      log(60, 'incident.postmortem_generated', `${lead.name} generated the postmortem (rules-engine)`, lead);
    }

    incidents.push(doc);
  });

  await Incident.collection.insertMany(incidents);
  await AuditLog.collection.insertMany(logs);
  await Counter.findOneAndUpdate({ _id: 'incident' }, { $set: { seq: plan.length } }, { upsert: true });
  return incidents;
}

const CHECK_EVERY_MINUTES = 10;
const CHECKS_PER_DAY = (24 * 60) / CHECK_EVERY_MINUTES;

function allComponentsOf(services) {
  return [
    ...Object.values(services.components.pixelgram),
    ...Object.values(services.components.payflow),
    ...Object.values(services.components.jobs),
  ];
}

async function createCheckHistory(services, incidents) {
  const docs = [];
  const now = Date.now();
  const outages = incidents
    .filter((i) => i.triggeredAt.getTime() > now - 8 * DAY)
    .map((i) => ({ components: i.components.map(String), from: i.triggeredAt.getTime(), to: i.resolvedAt.getTime() }));

  for (let step = 7 * CHECKS_PER_DAY; step >= 1; step -= 1) {
    const checkedAt = new Date(now - step * CHECK_EVERY_MINUTES * MINUTE);
    const wave = Math.sin((checkedAt.getHours() / 24) * Math.PI * 2);
    allComponentsOf(services).forEach((component) => {
      const t = checkedAt.getTime();
      const down = outages.some(
        (o) => o.components.includes(String(component._id)) && t >= o.from - CHECK_EVERY_MINUTES * MINUTE && t <= o.to
      );
      const isHeartbeat = component.type === 'heartbeat';
      const spike = Math.random() < 0.03 ? 600 : 0;
      docs.push({
        component: component._id,
        service: component.service,
        ok: !down,
        statusCode: down || isHeartbeat || component.type === 'tcp' ? null : 200,
        responseTimeMs: isHeartbeat ? null : down ? 3000 : Math.round(55 + wave * 25 + Math.random() * 90 + spike),
        error: down ? 'Connection refused' : null,
        checkedAt,
      });
    });
  }
  await CheckResult.collection.insertMany(docs);
}

async function createOlderDailyRollups(services, incidents) {
  const docs = [];
  const now = Date.now();
  for (let offset = 8; offset < 90; offset += 1) {
    const day = dayString(new Date(now - offset * DAY));
    allComponentsOf(services).forEach((component) => {
      const downtimeMinutes = incidents
        .filter((i) => dayString(i.triggeredAt) === day && i.components.some((c) => String(c) === String(component._id)))
        .reduce((sum, i) => sum + (i.resolvedAt - i.triggeredAt) / MINUTE, 0);
      const failed = Math.min(CHECKS_PER_DAY, Math.ceil(downtimeMinutes / CHECK_EVERY_MINUTES));
      const isHeartbeat = component.type === 'heartbeat';
      docs.push({
        component: component._id,
        service: component.service,
        day,
        checks: CHECKS_PER_DAY,
        ok: CHECKS_PER_DAY - failed,
        avgResponseMs: isHeartbeat ? null : 70 + Math.floor(Math.random() * 40),
        maxResponseMs: isHeartbeat ? null : 400 + Math.floor(Math.random() * 400),
        updatedAt: new Date(),
      });
    });
  }
  await UptimeDaily.collection.insertMany(docs);
}

async function createMaintenance(services, users) {
  const now = Date.now();
  const tomorrowTwoAm = new Date(now + DAY);
  tomorrowTwoAm.setHours(2, 0, 0, 0);
  await Maintenance.create([
    {
      service: services.payflow._id,
      title: 'Payment database upgrade',
      description: 'We are upgrading the payments database. Checkout may be briefly unavailable.',
      startsAt: tomorrowTwoAm,
      endsAt: new Date(tomorrowTwoAm.getTime() + 60 * MINUTE),
      components: [services.components.payflow.Checkout._id],
      createdBy: users.lead2._id,
    },
    {
      service: services.pixelgram._id,
      title: 'Stories storage migration',
      description: 'Moved stories media to a new storage cluster.',
      startsAt: new Date(now - 10 * DAY),
      endsAt: new Date(now - 10 * DAY + 45 * MINUTE),
      components: [services.components.pixelgram.Stories._id],
      createdBy: users.lead._id,
    },
  ]);
}

async function seed({ reset = false } = {}) {
  if (reset) await resetDatabase();
  const { users, teams } = await createPeopleAndTeams();
  const services = await createServices(teams);
  const incidents = await createHistory({ users, teams, services });
  await createCheckHistory(services, incidents);
  await rollup({ days: 8 });
  await createOlderDailyRollups(services, incidents);
  await createMaintenance(services, users);
  return { users, teams, services };
}

async function seedIfEmpty() {
  const count = await User.estimatedDocumentCount();
  if (count > 0) return false;
  await seed({ reset: false });
  return true;
}

module.exports = { seed, seedIfEmpty, resetDatabase, DEMO_USERS, DEMO_PASSWORD, DEMO_API_KEY, DEMO_HEARTBEAT_TOKEN };
