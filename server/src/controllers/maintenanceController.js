const { Maintenance, Service, Component } = require('../models');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const audit = require('../services/auditService');
const { emitOps, emitPublic } = require('../sockets');

const POPULATE = [
  { path: 'service', select: 'name slug isPublic' },
  { path: 'components', select: 'name' },
  { path: 'createdBy', select: 'name' },
];

function announce(maintenance) {
  emitOps('maintenance:updated', { _id: maintenance._id });
  if (maintenance.service && maintenance.service.isPublic) emitPublic('status:refresh', { slug: maintenance.service.slug });
}

async function validateComponents(serviceId, componentIds = []) {
  if (!componentIds.length) return [];
  const count = await Component.countDocuments({ _id: { $in: componentIds }, service: serviceId });
  if (count !== componentIds.length) throw new AppError('Some components do not belong to this service', 400);
  return componentIds;
}

const listMaintenance = asyncHandler(async (req, res) => {
  const now = new Date();
  const filter = {};
  if (req.query.service) filter.service = req.query.service;
  const scope = req.query.scope || 'current';
  if (scope === 'current') Object.assign(filter, { cancelledAt: null, endsAt: { $gt: now } });
  if (scope === 'active') Object.assign(filter, { cancelledAt: null, startsAt: { $lte: now }, endsAt: { $gt: now } });
  if (scope === 'past') filter.$or = [{ endsAt: { $lte: now } }, { cancelledAt: { $ne: null } }];

  const items = await Maintenance.find(filter)
    .populate(POPULATE)
    .sort(scope === 'past' ? { startsAt: -1 } : { startsAt: 1 })
    .limit(50);
  res.json({ success: true, count: items.length, data: items });
});

const createMaintenance = asyncHandler(async (req, res) => {
  const { serviceId, title, description, startsAt, endsAt, componentIds = [] } = req.body;
  const service = await Service.findById(serviceId);
  if (!service) throw new AppError('Service not found', 404);
  if (new Date(endsAt) <= new Date()) throw new AppError('The maintenance window must end in the future', 400);

  const maintenance = await Maintenance.create({
    service: service._id,
    components: await validateComponents(service._id, componentIds),
    title,
    description,
    startsAt: new Date(startsAt),
    endsAt: new Date(endsAt),
    createdBy: req.user._id,
  });
  await maintenance.populate(POPULATE);

  await audit.log({
    service,
    action: 'maintenance.scheduled',
    actor: req.user,
    message: `${req.user.name} scheduled maintenance "${title}" for ${service.name} (${maintenance.startsAt.toISOString()} to ${maintenance.endsAt.toISOString()})`,
  });
  announce(maintenance);
  res
    .status(201)
    .json({ success: true, message: 'Maintenance scheduled. Alerts are paused for this service during the window.', data: maintenance });
});

const updateMaintenance = asyncHandler(async (req, res) => {
  const maintenance = await Maintenance.findById(req.params.id);
  if (!maintenance) throw new AppError('Maintenance not found', 404);
  if (['completed', 'cancelled'].includes(maintenance.status)) throw new AppError(`This maintenance is already ${maintenance.status}`, 409);

  const { title, description, startsAt, endsAt, componentIds } = req.body;
  if (title !== undefined) maintenance.title = title;
  if (description !== undefined) maintenance.description = description;
  if (startsAt !== undefined) maintenance.startsAt = new Date(startsAt);
  if (endsAt !== undefined) maintenance.endsAt = new Date(endsAt);
  if (componentIds !== undefined) maintenance.components = await validateComponents(maintenance.service, componentIds);
  await maintenance.save();
  await maintenance.populate(POPULATE);

  await audit.log({
    service: maintenance.service,
    action: 'maintenance.updated',
    actor: req.user,
    message: `${req.user.name} updated maintenance "${maintenance.title}"`,
  });
  announce(maintenance);
  res.json({ success: true, message: 'Maintenance updated', data: maintenance });
});

const endMaintenance = asyncHandler(async (req, res) => {
  const maintenance = await Maintenance.findById(req.params.id);
  if (!maintenance) throw new AppError('Maintenance not found', 404);
  const status = maintenance.status;
  if (['completed', 'cancelled'].includes(status)) throw new AppError(`This maintenance is already ${status}`, 409);

  if (status === 'in_progress') maintenance.endsAt = new Date();
  else maintenance.cancelledAt = new Date();
  await maintenance.save();
  await maintenance.populate(POPULATE);

  await audit.log({
    service: maintenance.service,
    action: status === 'in_progress' ? 'maintenance.ended' : 'maintenance.cancelled',
    actor: req.user,
    message: `${req.user.name} ${status === 'in_progress' ? 'ended' : 'cancelled'} maintenance "${maintenance.title}"`,
  });
  announce(maintenance);
  res.json({ success: true, message: status === 'in_progress' ? 'Maintenance ended early' : 'Maintenance cancelled', data: maintenance });
});

module.exports = { listMaintenance, createMaintenance, updateMaintenance, endMaintenance };
