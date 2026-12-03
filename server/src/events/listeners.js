const { bus, EVENTS } = require('./bus');
const { Incident, Service, Component, Subscriber, Maintenance } = require('../models');
const incidentService = require('../services/incidentService');
const escalation = require('../services/escalation');
const autoHeal = require('../services/autoHeal');
const audit = require('../services/auditService');
const fileLogger = require('../utils/fileLogger');
const { emitPublic } = require('../sockets');

const locks = new Map();

function withLock(key, fn) {
  const previous = locks.get(key) || Promise.resolve();
  const current = previous.then(fn, fn);
  const settled = current.catch(() => {});
  locks.set(key, settled);
  settled.then(() => {
    if (locks.get(key) === settled) locks.delete(key);
  });
  return current;
}

const openIncidentFor = (serviceId) =>
  Incident.findOne({ service: serviceId, status: { $in: Incident.OPEN_STATUSES } }).sort({ triggeredAt: -1 });

async function suppressForMaintenance(service, component, error) {
  const window = await Maintenance.findActive(service._id, component._id);
  if (!window) return false;
  await Component.updateOne({ _id: component._id }, { $set: { alertSuppressed: true } });
  await audit.log({
    service,
    action: 'maintenance.suppressed',
    actorLabel: 'monitor',
    message: `${component.name} on ${service.name} went down during planned maintenance "${window.title}"${error ? ` (${error})` : ''}. No one was paged.`,
  });
  return true;
}

bus.safeOn(EVENTS.COMPONENT_DOWN, ({ component, error, afterMaintenance }) =>
  withLock(String(component.service), async () => {
    const service = await Service.findById(component.service);
    if (!service) return;
    if (await suppressForMaintenance(service, component, error)) return;
    if (afterMaintenance) await Component.updateOne({ _id: component._id }, { $set: { alertSuppressed: false } });
    const open = await openIncidentFor(service._id);

    if (open) {
      if (open.components.some((id) => String(id) === String(component._id))) return;
      open.components.push(component._id);
      const total = await Component.countDocuments({ service: service._id, isPaused: false });
      const raiseSeverity = open.components.length >= total && open.severity !== 'SEV1';
      if (raiseSeverity) {
        open.severity = 'SEV1';
        open.title = `${service.name} is down: all components affected`;
      }
      await open.save();
      await audit.log({
        incident: open,
        service,
        action: 'incident.component_added',
        actorLabel: 'monitor',
        message: `${component.name} is also down${error ? `: ${error}` : ''}`,
      });
      if (raiseSeverity) {
        await audit.log({
          incident: open,
          service,
          action: 'incident.severity_changed',
          actorLabel: 'monitor',
          message: 'Severity raised to SEV1 because every component is down',
        });
      }
      await incidentService.broadcast(open);
      return;
    }

    await incidentService.createIncident({
      service,
      components: [component._id],
      title: `${component.name} is down on ${service.name}`,
      description: `${afterMaintenance ? 'Still failing after the maintenance window ended. ' : ''}Health check for ${component.name} failed${error ? `: ${error}` : ''}`,
      severity: 'SEV2',
      source: 'monitor',
      actorLabel: 'monitor',
    });
  })
);

bus.safeOn(EVENTS.COMPONENT_DEGRADED, ({ component, responseTimeMs }) =>
  withLock(String(component.service), async () => {
    const open = await openIncidentFor(component.service);
    if (!open) return;
    await audit.log({
      incident: open,
      service: component.service,
      action: 'component.degraded',
      actorLabel: 'monitor',
      message: `${component.name} is responding slowly (${responseTimeMs}ms)`,
    });
  })
);

bus.safeOn(EVENTS.COMPONENT_RECOVERED, ({ component }) =>
  withLock(String(component.service), async () => {
    const open = await openIncidentFor(component.service);
    if (!open || !open.components.some((id) => String(id) === String(component._id))) return;

    await audit.log({
      incident: open,
      service: component.service,
      action: 'component.recovered',
      actorLabel: 'monitor',
      message: `${component.name} is healthy again`,
    });

    const tracked = await Component.find({ _id: { $in: open.components } }).select('status');
    const allHealthy = tracked.every((c) => c.status !== 'down');
    if (!allHealthy) {
      await incidentService.broadcast(open);
      return;
    }

    if (open.status === 'auto_healing') {
      await autoHeal.onRecovered(open);
      return;
    }

    await audit.log({
      incident: open,
      service: component.service,
      action: 'incident.recovered',
      actorLabel: 'monitor',
      message: 'All affected components are healthy. Confirm the fix and resolve the incident.',
    });
    await incidentService.broadcast(open);
  })
);

bus.safeOn(EVENTS.INCIDENT_CREATED, (incident) => {
  if (incident.status === 'auto_healing') return autoHeal.attempt(incident._id);
  return escalation.page(incident._id, 0);
});

bus.safeOn(EVENTS.HEAL_FAILED, (incident) => escalation.page(incident._id, 0));

bus.safeOn(EVENTS.REPORTS_SPIKE, ({ service, count }) =>
  withLock(String(service._id), async () => {
    const window = await Maintenance.findActive(service._id);
    if (window) {
      await audit.log({
        service,
        action: 'maintenance.suppressed',
        actorLabel: 'user-reports',
        message: `${count} user reports for ${service.name} during planned maintenance "${window.title}". No one was paged.`,
      });
      return;
    }
    const open = await openIncidentFor(service._id);
    if (open) {
      await audit.log({
        incident: open,
        service,
        action: 'reports.spike',
        actorLabel: 'user-reports',
        message: `${count} users reported problems in the last ${service.reportWindowMinutes} minutes`,
      });
      return;
    }
    await incidentService.createIncident({
      service,
      title: `Users are reporting problems with ${service.name}`,
      description: `${count} user reports in the last ${service.reportWindowMinutes} minutes, but health checks have not detected a failure yet.`,
      severity: 'SEV3',
      source: 'user_reports',
      actorLabel: 'user-reports',
    });
  })
);

bus.safeOn(EVENTS.INCIDENT_RESOLVED, async (incident) => {
  const service = await Service.findById(incident.service);
  if (!service) return;

  const subscribers = await Subscriber.find({ service: service._id });
  subscribers.forEach((subscriber) => {
    fileLogger.write(
      'notifications.log',
      `EMAIL to=${subscriber.email} subject="[Resolved] ${service.name}: ${incident.title}" incident=${incident.code}`
    );
  });

  if (subscribers.length) {
    await audit.log({
      incident,
      service,
      action: 'subscribers.notified',
      actorLabel: 'notifier',
      message: `Notified ${subscribers.length} status page subscriber${subscribers.length === 1 ? '' : 's'} that the issue is resolved`,
    });
  }

  if (service.isPublic) {
    emitPublic('incident:resolved', {
      slug: service.slug,
      serviceName: service.name,
      code: incident.code,
      title: incident.title,
    });
  }
});

module.exports = { withLock };
