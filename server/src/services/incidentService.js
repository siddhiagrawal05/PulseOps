const { Incident, Counter, User } = require('../models');
const { bus, EVENTS } = require('../events/bus');
const { emitOps, emitPublic, emitToUser } = require('../sockets');
const audit = require('./auditService');
const AppError = require('../utils/AppError');

const POPULATE = [
  { path: 'service', select: 'name slug status isPublic team' },
  { path: 'components', select: 'name status' },
  { path: 'assignedTo', select: 'name email role' },
  { path: 'acknowledgedBy', select: 'name' },
  { path: 'resolvedBy', select: 'name' },
  { path: 'team', select: 'name' },
];

async function findOrFail(id) {
  const incident = await Incident.findById(id);
  if (!incident) throw new AppError('Incident not found', 404);
  return incident;
}

async function broadcast(incident) {
  const populated = await Incident.findById(incident._id).populate(POPULATE);
  if (!populated) return null;
  emitOps('incident:updated', populated.toJSON());
  if (populated.service && populated.service.isPublic) {
    emitPublic('status:refresh', { slug: populated.service.slug });
  }
  return populated;
}

async function nextCode() {
  const seq = await Counter.next('incident');
  return `INC-${1000 + seq}`;
}

async function createIncident({
  service,
  components = [],
  title,
  description = '',
  severity = 'SEV2',
  source,
  actor = null,
  actorLabel,
  externalRef = null,
}) {
  const healable = source === 'monitor' && service.autoHeal && service.autoHeal.enabled;
  const incident = await Incident.create({
    code: await nextCode(),
    title,
    description,
    service: service._id,
    components,
    team: service.team,
    severity,
    status: healable ? 'auto_healing' : 'triggered',
    source,
    externalRef,
  });

  await audit.log({
    incident,
    service,
    action: 'incident.created',
    actor,
    actorLabel,
    message: `${incident.code} opened as ${severity} by ${source.replace('_', ' ')}: ${title}`,
  });

  const populated = await broadcast(incident);
  emitOps('incident:new', populated.toJSON());
  bus.emit(EVENTS.INCIDENT_CREATED, incident);
  return populated;
}

async function acknowledge(id, user) {
  const incident = await findOrFail(id);
  if (!['triggered', 'auto_healing'].includes(incident.status)) {
    throw new AppError(`Cannot acknowledge an incident that is already ${incident.status}`, 409);
  }
  const tookOverFromHeal = incident.status === 'auto_healing';
  incident.status = 'acknowledged';
  incident.acknowledgedAt = new Date();
  incident.acknowledgedBy = user._id;
  incident.nextEscalationAt = null;
  if (!incident.assignedTo) incident.assignedTo = user._id;
  await incident.save();

  await audit.log({
    incident,
    service: incident.service,
    action: 'incident.acknowledged',
    actor: user,
    message: `${user.name} acknowledged the incident${tookOverFromHeal ? ' and took over from auto-heal' : ''}. Escalation stopped.`,
  });

  bus.emit(EVENTS.INCIDENT_ACKNOWLEDGED, incident);
  return broadcast(incident);
}

async function startInvestigating(id, user) {
  const incident = await findOrFail(id);
  if (incident.status !== 'acknowledged') {
    throw new AppError('Only acknowledged incidents can move to investigating', 409);
  }
  incident.status = 'investigating';
  await incident.save();
  await audit.log({
    incident,
    service: incident.service,
    action: 'incident.investigating',
    actor: user,
    message: `${user.name} started investigating`,
  });
  return broadcast(incident);
}

async function resolve(id, user, note = '', resolution = 'manual') {
  const incident = await findOrFail(id);
  if (incident.status === 'resolved') throw new AppError('Incident is already resolved', 409);

  const now = new Date();
  incident.status = 'resolved';
  incident.resolvedAt = now;
  incident.resolution = resolution;
  incident.resolutionNote = note;
  incident.nextEscalationAt = null;
  if (user) {
    incident.resolvedBy = user._id;
    if (!incident.acknowledgedAt) {
      incident.acknowledgedAt = now;
      incident.acknowledgedBy = user._id;
    }
  }
  await incident.save();

  await audit.log({
    incident,
    service: incident.service,
    action: resolution === 'auto_healed' ? 'incident.auto_healed' : 'incident.resolved',
    actor: user,
    actorLabel: user ? user.name : 'auto-heal',
    message: user ? `${user.name} resolved the incident${note ? `: ${note}` : ''}` : note,
  });

  bus.emit(EVENTS.INCIDENT_RESOLVED, incident);
  return broadcast(incident);
}

async function assign(id, assigneeId, actor) {
  const incident = await findOrFail(id);
  if (incident.status === 'resolved') throw new AppError('Cannot reassign a resolved incident', 409);
  const assignee = await User.findOne({ _id: assigneeId, isActive: true });
  if (!assignee) throw new AppError('Assignee not found or inactive', 404);
  if (assignee.role === 'stakeholder') throw new AppError('Stakeholders cannot be assigned incidents', 400);

  incident.assignedTo = assignee._id;
  await incident.save();
  await audit.log({
    incident,
    service: incident.service,
    action: 'incident.assigned',
    actor,
    message: `${actor.name} assigned the incident to ${assignee.name}`,
  });

  const populated = await broadcast(incident);
  emitToUser(assignee._id, 'incident:assigned', { incident: populated.toJSON(), by: actor.name });
  return populated;
}

async function setSeverity(id, severity, actor) {
  const incident = await findOrFail(id);
  const previous = incident.severity;
  if (previous === severity) return broadcast(incident);
  incident.severity = severity;
  await incident.save();
  await audit.log({
    incident,
    service: incident.service,
    action: 'incident.severity_changed',
    actor,
    message: `${actor.name} changed severity from ${previous} to ${severity}`,
  });
  return broadcast(incident);
}

async function setPublicMessage(id, text, actor) {
  const incident = await findOrFail(id);
  incident.publicMessage = { text, updatedAt: new Date() };
  await incident.save();
  await audit.log({
    incident,
    service: incident.service,
    action: 'incident.public_update',
    actor,
    message: `${actor.name} posted a status page update: "${text}"`,
  });
  return broadcast(incident);
}

module.exports = {
  POPULATE,
  findOrFail,
  broadcast,
  createIncident,
  acknowledge,
  startInvestigating,
  resolve,
  assign,
  setSeverity,
  setPublicMessage,
};
