const { Incident, Service, Component, ChatMessage } = require('../models');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const incidentService = require('../services/incidentService');
const audit = require('../services/auditService');
const ai = require('../services/ai');
const { findSimilar } = require('../services/similarity');
const { emitToIncident } = require('../sockets');

const splitList = (value) =>
  String(value)
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);

function buildFilter(query, user) {
  const filter = {};
  if (query.status) {
    filter.status = query.status === 'open' ? { $in: Incident.OPEN_STATUSES } : { $in: splitList(query.status) };
  }
  if (query.severity) filter.severity = { $in: splitList(query.severity) };
  if (query.source) filter.source = { $in: splitList(query.source) };
  if (query.service) filter.service = query.service;
  if (query.team) filter.team = query.team;
  if (query.assignedTo) filter.assignedTo = query.assignedTo === 'me' ? user._id : query.assignedTo;
  if (query.from || query.to) {
    filter.triggeredAt = {};
    if (query.from) filter.triggeredAt.$gte = new Date(query.from);
    if (query.to) filter.triggeredAt.$lte = new Date(query.to);
  }
  if (query.q) filter.$text = { $search: String(query.q) };
  return filter;
}

const listIncidents = asyncHandler(async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
  const filter = buildFilter(req.query, req.user);

  const [items, total] = await Promise.all([
    Incident.find(filter)
      .populate(incidentService.POPULATE)
      .sort({ triggeredAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    Incident.countDocuments(filter),
  ]);

  res.json({ success: true, data: { items, total, page, pages: Math.ceil(total / limit) || 1, limit } });
});

const getIncident = asyncHandler(async (req, res) => {
  const incident = await Incident.findById(req.params.id).populate(incidentService.POPULATE);
  if (!incident) throw new AppError('Incident not found', 404);
  const [timeline, messageCount] = await Promise.all([
    audit.timelineFor(incident._id),
    ChatMessage.countDocuments({ incident: incident._id }),
  ]);
  res.json({ success: true, data: { incident, timeline, messageCount } });
});

const getTimeline = asyncHandler(async (req, res) => {
  await incidentService.findOrFail(req.params.id);
  const timeline = await audit.timelineFor(req.params.id);
  res.json({ success: true, count: timeline.length, data: timeline });
});

const createIncident = asyncHandler(async (req, res) => {
  const { serviceId, title, description, severity, componentIds = [] } = req.body;
  const service = await Service.findById(serviceId);
  if (!service) throw new AppError('Service not found', 404);

  if (componentIds.length) {
    const found = await Component.countDocuments({ _id: { $in: componentIds }, service: service._id });
    if (found !== componentIds.length) throw new AppError('Some components do not belong to this service', 400);
  }

  const incident = await incidentService.createIncident({
    service,
    components: componentIds,
    title,
    description,
    severity,
    source: 'manual',
    actor: req.user,
  });
  res.status(201).json({ success: true, message: 'Incident declared', data: incident });
});

const acknowledge = asyncHandler(async (req, res) => {
  const incident = await incidentService.acknowledge(req.params.id, req.user);
  res.json({ success: true, message: 'Incident acknowledged', data: incident });
});

const updateStatus = asyncHandler(async (req, res) => {
  const incident = await incidentService.startInvestigating(req.params.id, req.user);
  res.json({ success: true, message: 'Incident is now being investigated', data: incident });
});

const resolve = asyncHandler(async (req, res) => {
  const incident = await incidentService.resolve(req.params.id, req.user, req.body.note || '');
  res.json({ success: true, message: 'Incident resolved', data: incident });
});

const assign = asyncHandler(async (req, res) => {
  const incident = await incidentService.assign(req.params.id, req.body.userId, req.user);
  res.json({ success: true, message: 'Incident assigned', data: incident });
});

const setSeverity = asyncHandler(async (req, res) => {
  const incident = await incidentService.setSeverity(req.params.id, req.body.severity, req.user);
  res.json({ success: true, message: 'Severity updated', data: incident });
});

const setPublicMessage = asyncHandler(async (req, res) => {
  const incident = await incidentService.setPublicMessage(req.params.id, req.body.text.trim(), req.user);
  res.json({ success: true, message: 'Status page updated', data: incident });
});

const listMessages = asyncHandler(async (req, res) => {
  await incidentService.findOrFail(req.params.id);
  const messages = await ChatMessage.find({ incident: req.params.id }).populate('author', 'name role').sort({ createdAt: 1 }).limit(500);
  res.json({ success: true, count: messages.length, data: messages });
});

const postMessage = asyncHandler(async (req, res) => {
  await incidentService.findOrFail(req.params.id);
  const message = await ChatMessage.create({ incident: req.params.id, author: req.user._id, text: req.body.text });
  await message.populate('author', 'name role');
  emitToIncident(req.params.id, 'chat:message', message.toJSON());
  res.status(201).json({ success: true, data: message });
});

const generatePostmortem = asyncHandler(async (req, res) => {
  const incident = await Incident.findById(req.params.id).populate(incidentService.POPULATE);
  if (!incident) throw new AppError('Incident not found', 404);
  if (incident.status !== 'resolved') throw new AppError('Resolve the incident before generating a postmortem', 409);

  const timeline = await audit.timelineFor(incident._id);
  const postmortem = await ai.generatePostmortem(incident, timeline);
  incident.postmortem = { ...postmortem, generatedAt: new Date() };
  await incident.save();

  await audit.log({
    incident,
    service: incident.service,
    action: 'incident.postmortem_generated',
    actor: req.user,
    message: `${req.user.name} generated the postmortem (${postmortem.generatedBy})`,
  });
  await incidentService.broadcast(incident);
  res.json({ success: true, message: 'Postmortem generated', data: incident.postmortem });
});

const getSummary = asyncHandler(async (req, res) => {
  const incident = await Incident.findById(req.params.id).populate(incidentService.POPULATE);
  if (!incident) throw new AppError('Incident not found', 404);
  const timeline = await audit.timelineFor(incident._id);
  const summary = await ai.stakeholderSummary(incident, timeline);
  res.json({ success: true, data: summary });
});

const getSimilar = asyncHandler(async (req, res) => {
  const incident = await Incident.findById(req.params.id);
  if (!incident) throw new AppError('Incident not found', 404);
  const similar = await findSimilar(incident);
  res.json({ success: true, count: similar.length, data: similar });
});

const getSuggestions = asyncHandler(async (req, res) => {
  const incident = await Incident.findById(req.params.id).populate(incidentService.POPULATE);
  if (!incident) throw new AppError('Incident not found', 404);
  const [timeline, similar] = await Promise.all([audit.timelineFor(incident._id), findSimilar(incident)]);
  const suggestions = await ai.suggestNextSteps(incident, timeline, similar);
  res.json({ success: true, data: { ...suggestions, basedOn: similar.slice(0, 3).map((s) => s.code) } });
});

module.exports = {
  getSimilar,
  getSuggestions,
  listIncidents,
  getIncident,
  getTimeline,
  createIncident,
  acknowledge,
  updateStatus,
  resolve,
  assign,
  setSeverity,
  setPublicMessage,
  listMessages,
  postMessage,
  generatePostmortem,
  getSummary,
};
