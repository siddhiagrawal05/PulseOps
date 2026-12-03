const { Incident, Component } = require('../models');
const asyncHandler = require('../utils/asyncHandler');
const AppError = require('../utils/AppError');
const incidentService = require('../services/incidentService');
const audit = require('../services/auditService');
const ai = require('../services/ai');

const receiveAlert = asyncHandler(async (req, res) => {
  const { service } = req;
  const { title, message = '', severity, component, externalRef } = req.body;

  if (externalRef) {
    const existing = await Incident.findOne({
      service: service._id,
      externalRef,
      status: { $in: Incident.OPEN_STATUSES },
    });
    if (existing) {
      await audit.log({
        incident: existing,
        service,
        action: 'alert.repeated',
        actorLabel: `api:${service.slug}`,
        message: `Repeated alert received: ${title}`,
      });
      return res.json({
        success: true,
        message: 'Alert matched an open incident and was grouped into it',
        data: { incident: existing.code, deduplicated: true },
      });
    }
  }

  let components = [];
  if (component) {
    const match = await Component.findOne({
      service: service._id,
      name: new RegExp(`^${String(component).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'),
    });
    if (!match) throw new AppError(`Component "${component}" not found on ${service.name}`, 404);
    components = [match._id];
  }

  let finalSeverity = severity;
  let classifiedBy = 'sender';
  if (!finalSeverity) {
    const classified = await ai.classifyAlert(title, message);
    finalSeverity = classified.severity;
    classifiedBy = classified.classifiedBy;
  }

  const incident = await incidentService.createIncident({
    service,
    components,
    title,
    description: message,
    severity: finalSeverity,
    source: 'api',
    actorLabel: `api:${service.slug}`,
    externalRef: externalRef || null,
  });

  return res.status(201).json({
    success: true,
    message: 'Alert received and incident opened',
    data: { incident: incident.code, id: incident._id, severity: finalSeverity, classifiedBy, deduplicated: false },
  });
});

module.exports = { receiveAlert };
