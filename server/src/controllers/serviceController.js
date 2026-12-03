const { Service, Component, Incident, CheckResult, Team, UptimeDaily, Maintenance } = require('../models');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const audit = require('../services/auditService');
const autoHeal = require('../services/autoHeal');
const monitor = require('../services/monitor');
const { refreshServiceStatus } = require('../services/serviceStatus');
const { generateApiKey, hashApiKey, keyPrefix } = require('../utils/apiKeys');

const COMPONENT_FIELDS = [
  'name',
  'type',
  'keyword',
  'sslWarningDays',
  'graceSeconds',
  'checkUrl',
  'method',
  'expectedStatus',
  'intervalSeconds',
  'timeoutMs',
  'degradedThresholdMs',
  'failureThreshold',
  'isPaused',
];

const pick = (source, fields) =>
  fields.reduce((acc, field) => {
    if (source[field] !== undefined) acc[field] = source[field];
    return acc;
  }, {});

async function findService(id) {
  const service = await Service.findById(id);
  if (!service) throw new AppError('Service not found', 404);
  return service;
}

async function recentChecksFor(serviceIds) {
  const rows = await CheckResult.aggregate([
    { $match: { service: { $in: serviceIds }, checkedAt: { $gte: new Date(Date.now() - 60 * 60 * 1000) } } },
    {
      $group: {
        _id: '$component',
        recent: { $topN: { n: 30, sortBy: { checkedAt: -1 }, output: { t: '$checkedAt', ms: '$responseTimeMs', ok: '$ok' } } },
      },
    },
  ]);
  return new Map(rows.map((r) => [String(r._id), r.recent.reverse()]));
}

const withRecent = (components, recentMap) => components.map((c) => ({ ...c.toJSON(), recentChecks: recentMap.get(String(c._id)) || [] }));

async function serviceWithDetails(service) {
  const [components, openIncidents] = await Promise.all([
    Component.find({ service: service._id }).sort({ name: 1 }),
    Incident.find({ service: service._id, status: { $in: Incident.OPEN_STATUSES } })
      .select('code title severity status triggeredAt')
      .sort({ triggeredAt: -1 }),
  ]);
  await service.populate('team', 'name');
  const recentMap = await recentChecksFor([service._id]);
  return { ...service.toJSON(), components: withRecent(components, recentMap), openIncidents };
}

const listServices = asyncHandler(async (req, res) => {
  const services = await Service.find().populate('team', 'name').sort({ name: 1 });
  const ids = services.map((s) => s._id);
  const now = new Date();
  const [components, openCounts, recentMap, maintenance] = await Promise.all([
    Component.find({ service: { $in: ids } }).sort({ name: 1 }),
    Incident.aggregate([
      { $match: { service: { $in: ids }, status: { $in: Incident.OPEN_STATUSES } } },
      { $group: { _id: '$service', count: { $sum: 1 } } },
    ]),
    recentChecksFor(ids),
    Maintenance.find({ service: { $in: ids }, cancelledAt: null, endsAt: { $gt: now } }).sort({ startsAt: 1 }),
  ]);
  const data = services.map((service) => ({
    ...service.toJSON(),
    components: withRecent(
      components.filter((c) => String(c.service) === String(service._id)),
      recentMap
    ),
    openIncidents: (openCounts.find((o) => String(o._id) === String(service._id)) || { count: 0 }).count,
    maintenance: maintenance.filter((m) => String(m.service) === String(service._id)),
  }));
  res.json({ success: true, count: data.length, data });
});

const getService = asyncHandler(async (req, res) => {
  const service = await findService(req.params.id);
  res.json({ success: true, data: await serviceWithDetails(service) });
});

const createService = asyncHandler(async (req, res) => {
  const { name, description, team, isPublic, autoHeal: heal, reportThreshold, reportWindowMinutes, sloTarget, components = [] } = req.body;
  if (!(await Team.exists({ _id: team }))) throw new AppError('Team not found', 404);

  const service = await Service.create({
    name,
    description,
    team,
    isPublic,
    autoHeal: heal,
    reportThreshold,
    reportWindowMinutes,
    sloTarget,
  });
  try {
    for (const component of components) {
      await Component.create({ ...pick(component, COMPONENT_FIELDS), service: service._id });
    }
  } catch (err) {
    await Component.deleteMany({ service: service._id });
    await service.deleteOne();
    throw err;
  }

  await audit.log({ service, action: 'service.created', actor: req.user, message: `${req.user.name} created service ${service.name}` });
  res.status(201).json({ success: true, message: 'Service created', data: await serviceWithDetails(service) });
});

const updateService = asyncHandler(async (req, res) => {
  const service = await findService(req.params.id);
  const { name, description, team, isPublic, autoHeal: heal, reportThreshold, reportWindowMinutes, sloTarget } = req.body;

  if (sloTarget !== undefined) service.sloTarget = sloTarget;
  if (team !== undefined) {
    if (!(await Team.exists({ _id: team }))) throw new AppError('Team not found', 404);
    service.team = team;
  }
  if (name !== undefined) service.name = name;
  if (description !== undefined) service.description = description;
  if (isPublic !== undefined) service.isPublic = isPublic;
  if (reportThreshold !== undefined) service.reportThreshold = reportThreshold;
  if (reportWindowMinutes !== undefined) service.reportWindowMinutes = reportWindowMinutes;
  if (heal) {
    ['enabled', 'healUrl', 'maxAttempts', 'waitSeconds'].forEach((field) => {
      if (heal[field] !== undefined) service.autoHeal[field] = heal[field];
    });
  }

  await service.save();
  await audit.log({ service, action: 'service.updated', actor: req.user, message: `${req.user.name} updated service ${service.name}` });
  res.json({ success: true, message: 'Service updated', data: await serviceWithDetails(service) });
});

const deleteService = asyncHandler(async (req, res) => {
  const service = await findService(req.params.id);
  const open = await Incident.countDocuments({ service: service._id, status: { $in: Incident.OPEN_STATUSES } });
  if (open) throw new AppError('Resolve all open incidents before deleting this service', 409);

  await Promise.all([
    Component.deleteMany({ service: service._id }),
    CheckResult.deleteMany({ service: service._id }),
    UptimeDaily.deleteMany({ service: service._id }),
    Maintenance.deleteMany({ service: service._id }),
  ]);
  await service.deleteOne();
  await audit.log({ action: 'service.deleted', actor: req.user, message: `${req.user.name} deleted service ${service.name}` });
  res.json({ success: true, message: 'Service deleted' });
});

const addComponent = asyncHandler(async (req, res) => {
  const service = await findService(req.params.id);
  const component = await Component.create({ ...pick(req.body, COMPONENT_FIELDS), service: service._id });
  await refreshServiceStatus(service._id);
  await audit.log({
    service,
    action: 'component.created',
    actor: req.user,
    message: `${req.user.name} added component ${component.name} to ${service.name}`,
  });
  res.status(201).json({ success: true, message: 'Component added', data: component });
});

const updateComponent = asyncHandler(async (req, res) => {
  const component = await Component.findOne({ _id: req.params.componentId, service: req.params.id });
  if (!component) throw new AppError('Component not found in this service', 404);
  Object.assign(component, pick(req.body, COMPONENT_FIELDS));
  if (req.body.checkUrl || req.body.isPaused === false) component.nextCheckAt = new Date();
  await component.save();
  await refreshServiceStatus(component.service);
  res.json({ success: true, message: 'Component updated', data: component });
});

const deleteComponent = asyncHandler(async (req, res) => {
  const component = await Component.findOne({ _id: req.params.componentId, service: req.params.id });
  if (!component) throw new AppError('Component not found in this service', 404);
  await Promise.all([CheckResult.deleteMany({ component: component._id }), UptimeDaily.deleteMany({ component: component._id })]);
  await component.deleteOne();
  await refreshServiceStatus(req.params.id);
  await audit.log({
    service: req.params.id,
    action: 'component.deleted',
    actor: req.user,
    message: `${req.user.name} deleted component ${component.name}`,
  });
  res.json({ success: true, message: 'Component deleted' });
});

const rotateApiKey = asyncHandler(async (req, res) => {
  const service = await findService(req.params.id);
  const apiKey = generateApiKey();
  service.apiKeyHash = hashApiKey(apiKey);
  service.apiKeyPrefix = keyPrefix(apiKey);
  await service.save();
  await audit.log({
    service,
    action: 'service.api_key_rotated',
    actor: req.user,
    message: `${req.user.name} generated a new API key for ${service.name}`,
  });
  res.json({
    success: true,
    message: 'Copy this key now. It will not be shown again.',
    data: { apiKey, apiKeyPrefix: service.apiKeyPrefix },
  });
});

const heal = asyncHandler(async (req, res) => {
  const service = await findService(req.params.id);
  const result = await autoHeal.manualHeal(service, req.user);
  res.json({ success: true, message: result.message, data: result });
});

const checkNow = asyncHandler(async (req, res) => {
  const service = await findService(req.params.id);
  const components = await Component.find({ service: service._id, isPaused: false });
  const results = await Promise.all(
    components.map(async (component) => ({ component: component.name, ...(await monitor.checkComponent(component)) }))
  );
  res.json({ success: true, message: `Checked ${results.length} components`, data: results });
});

module.exports = {
  listServices,
  getService,
  createService,
  updateService,
  deleteService,
  addComponent,
  updateComponent,
  deleteComponent,
  rotateApiKey,
  heal,
  checkNow,
};
