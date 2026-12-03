const config = require('../config/env');
const { Service, Component, Incident, Subscriber, Maintenance, UptimeDaily } = require('../models');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const spikeDetector = require('../services/spikeDetector');

const SEVERITY_RANK = { SEV1: 1, SEV2: 2, SEV3: 3 };

async function findPublicService(slug) {
  const service = await Service.findOne({ slug, isPublic: true });
  if (!service) throw new AppError('Service not found', 404);
  return service;
}

const publicIncident = (incident) => ({
  code: incident.code,
  title: incident.title,
  severity: incident.severity,
  status: incident.status,
  components: (incident.components || []).map((c) => c.name),
  publicMessage: incident.publicMessage && incident.publicMessage.text ? incident.publicMessage : null,
  triggeredAt: incident.triggeredAt,
  resolvedAt: incident.resolvedAt || null,
});

const publicMaintenance = (m) => ({
  _id: m._id,
  title: m.title,
  description: m.description,
  startsAt: m.startsAt,
  endsAt: m.endsAt,
  status: m.status,
  components: (m.components || []).map((c) => c.name),
});

async function describeService(service) {
  const now = new Date();
  const [components, active, recent, reports, maintenance] = await Promise.all([
    Component.find({ service: service._id, isPaused: false }).select('name status lastCheckedAt lastResponseTimeMs').sort({ name: 1 }),
    Incident.find({ service: service._id, status: { $in: Incident.OPEN_STATUSES } })
      .populate('components', 'name')
      .sort({ triggeredAt: -1 }),
    Incident.find({ service: service._id, status: 'resolved', resolvedAt: { $gte: new Date(Date.now() - 7 * 86400000) } })
      .populate('components', 'name')
      .sort({ resolvedAt: -1 })
      .limit(5),
    spikeDetector.recentCount(service),
    Maintenance.find({
      service: service._id,
      cancelledAt: null,
      endsAt: { $gt: now },
      startsAt: { $lte: new Date(now.getTime() + 7 * 86400000) },
    })
      .populate('components', 'name')
      .sort({ startsAt: 1 }),
  ]);
  const activeMaintenance = maintenance.filter((m) => m.startsAt <= now);
  return {
    name: service.name,
    slug: service.slug,
    description: service.description,
    status: service.status,
    components: components.map((c) => ({
      _id: c._id,
      name: c.name,
      status: c.status,
      lastCheckedAt: c.lastCheckedAt,
      responseTimeMs: c.lastResponseTimeMs,
    })),
    activeIncidents: active.map(publicIncident),
    recentIncidents: recent.map(publicIncident),
    reports: { count: reports, threshold: service.reportThreshold, windowMinutes: service.reportWindowMinutes },
    inMaintenance: activeMaintenance.length > 0,
    maintenance: {
      active: activeMaintenance.map(publicMaintenance),
      upcoming: maintenance.filter((m) => m.startsAt > now).map(publicMaintenance),
    },
  };
}

const status = asyncHandler(async (req, res) => {
  const services = await Service.find({ isPublic: true }).sort({ name: 1 });
  const described = await Promise.all(services.map(describeService));
  const rank = { operational: 0, degraded: 1, partial_outage: 2, major_outage: 3 };
  const worst = described.reduce((acc, s) => (rank[s.status] > rank[acc] ? s.status : acc), 'operational');
  res.json({ success: true, data: { overall: worst, updatedAt: new Date(), services: described } });
});

const serviceDetail = asyncHandler(async (req, res) => {
  const service = await findPublicService(req.params.slug);
  res.json({ success: true, data: await describeService(service) });
});

const history = asyncHandler(async (req, res) => {
  const service = await findPublicService(req.params.slug);
  const days = Math.min(90, Math.max(7, parseInt(req.query.days, 10) || 90));
  const since = new Date(Date.now() - days * 86400000);

  const daily = await UptimeDaily.aggregate([
    { $match: { service: service._id, day: { $gte: new Intl.DateTimeFormat('en-CA', { timeZone: config.timezone }).format(since) } } },
    { $group: { _id: '$day', checks: { $sum: '$checks' }, ok: { $sum: '$ok' } } },
  ]);

  const rows = await Incident.aggregate([
    { $match: { service: service._id, triggeredAt: { $gte: since } } },
    {
      $group: {
        _id: { $dateToString: { format: '%Y-%m-%d', date: '$triggeredAt', timezone: config.timezone } },
        incidents: { $sum: 1 },
        severities: { $addToSet: '$severity' },
        downtimeMs: { $sum: { $subtract: [{ $ifNull: ['$resolvedAt', '$$NOW'] }, '$triggeredAt'] } },
      },
    },
  ]);

  const format = new Intl.DateTimeFormat('en-CA', { timeZone: config.timezone });
  let totalDowntimeMs = 0;
  const bars = [];
  for (let i = days - 1; i >= 0; i -= 1) {
    const date = format.format(new Date(Date.now() - i * 86400000));
    const row = rows.find((r) => r._id === date);
    const checks = daily.find((d) => d._id === date);
    const checkUptime = checks && checks.checks ? Number(((checks.ok / checks.checks) * 100).toFixed(3)) : null;
    if (!row) {
      bars.push({ date, level: 'operational', incidents: 0, downtimeMinutes: 0, checkUptime });
    } else {
      totalDowntimeMs += row.downtimeMs;
      const worst = row.severities.sort((a, b) => SEVERITY_RANK[a] - SEVERITY_RANK[b])[0];
      bars.push({
        date,
        level: worst === 'SEV1' ? 'major' : worst === 'SEV2' ? 'partial' : 'minor',
        incidents: row.incidents,
        downtimeMinutes: Math.round(row.downtimeMs / 60000),
        checkUptime,
      });
    }
  }

  const totalChecks = daily.reduce((sum, d) => sum + d.checks, 0);
  const totalOk = daily.reduce((sum, d) => sum + d.ok, 0);
  const uptimePercent = totalChecks ? (totalOk / totalChecks) * 100 : Math.max(0, 100 - (totalDowntimeMs / (days * 86400000)) * 100);
  res.json({
    success: true,
    data: {
      slug: service.slug,
      days,
      uptimePercent: Number(uptimePercent.toFixed(3)),
      source: totalChecks ? 'health-checks' : 'incidents',
      bars,
    },
  });
});

const report = asyncHandler(async (req, res) => {
  const service = await findPublicService(req.params.slug);
  let componentId = null;
  if (req.body.componentId) {
    const component = await Component.findOne({ _id: req.body.componentId, service: service._id });
    if (!component) throw new AppError('Component not found for this service', 404);
    componentId = component._id;
  }
  const result = await spikeDetector.recordReport({ service, componentId, ip: req.ip });
  res.status(201).json({ success: true, message: 'Thanks, your report helps us find problems faster.', data: result });
});

const subscribe = asyncHandler(async (req, res) => {
  const service = await findPublicService(req.params.slug);
  const email = req.body.email.toLowerCase().trim();
  const existing = await Subscriber.findOne({ service: service._id, email });
  if (!existing) await Subscriber.create({ service: service._id, email });
  res.status(existing ? 200 : 201).json({
    success: true,
    message: existing ? 'You are already subscribed.' : `You will be notified when ${service.name} issues are resolved.`,
  });
});

module.exports = { status, serviceDetail, history, report, subscribe };
