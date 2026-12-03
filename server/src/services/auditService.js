const { AuditLog } = require('../models');
const { emitToIncident, emitOps } = require('../sockets');

const idOf = (value) => {
  if (value === null || value === undefined) return null;
  return value._id ? value._id : value;
};

async function log({ incident = null, service = null, action, actor = null, actorLabel, message, meta = {} }) {
  const entry = await AuditLog.create({
    incident: idOf(incident),
    service: idOf(service),
    action,
    actor: idOf(actor),
    actorLabel: actorLabel || (actor && actor.name) || 'system',
    message,
    meta,
  });

  if (entry.incident) {
    const json = entry.toJSON();
    emitToIncident(String(entry.incident), 'timeline:new', json);
    emitOps('activity:new', {
      ...json,
      incident: {
        _id: entry.incident,
        code: incident && incident.code ? incident.code : null,
        title: incident && incident.title ? incident.title : null,
      },
    });
  }

  return entry;
}

const timelineFor = (incidentId) => AuditLog.find({ incident: incidentId }).sort({ createdAt: 1 });

module.exports = { log, timelineFor, idOf };
