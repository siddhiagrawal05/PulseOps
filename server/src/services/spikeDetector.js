const crypto = require('crypto');
const { UserReport } = require('../models');
const { bus, EVENTS } = require('../events/bus');
const { emitOps, emitPublic } = require('../sockets');

const windowStart = (service) => new Date(Date.now() - service.reportWindowMinutes * 60 * 1000);

async function recentCount(service) {
  return UserReport.countDocuments({ service: service._id, createdAt: { $gte: windowStart(service) } });
}

async function recordReport({ service, componentId = null, ip = '' }) {
  const day = new Date().toISOString().slice(0, 10);
  const reporterHash = crypto.createHash('sha256').update(`${ip}:${service._id}:${day}`).digest('hex');

  await UserReport.create({ service: service._id, component: componentId, reporterHash });
  const count = await recentCount(service);

  const payload = {
    slug: service.slug,
    serviceId: service._id,
    count,
    threshold: service.reportThreshold,
    windowMinutes: service.reportWindowMinutes,
  };
  emitPublic('reports:count', payload);
  emitOps('reports:count', payload);

  if (count % service.reportThreshold === 0) {
    bus.emit(EVENTS.REPORTS_SPIKE, { service, count });
  }

  return payload;
}

module.exports = { recordReport, recentCount };
