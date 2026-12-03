const { Service, Component } = require('../models');
const { bus, EVENTS } = require('../events/bus');
const { emitOps, emitPublic } = require('../sockets');

function computeServiceStatus(statuses) {
  if (!statuses.length) return 'operational';
  const down = statuses.filter((s) => s === 'down').length;
  if (down === statuses.length) return 'major_outage';
  if (down > 0) return 'partial_outage';
  if (statuses.includes('degraded')) return 'degraded';
  return 'operational';
}

async function refreshServiceStatus(serviceId) {
  const service = await Service.findById(serviceId);
  if (!service) return null;

  const components = await Component.find({ service: serviceId, isPaused: false }).select('status');
  const next = computeServiceStatus(components.map((c) => c.status));
  const previous = service.status;

  if (next !== previous) {
    service.status = next;
    await service.save();
    bus.emit(EVENTS.SERVICE_STATUS_CHANGED, { service, previous });
  }

  emitOps('service:updated', { _id: service._id, status: service.status, slug: service.slug });
  if (service.isPublic) emitPublic('status:refresh', { slug: service.slug });
  return service;
}

module.exports = { computeServiceStatus, refreshServiceStatus };
