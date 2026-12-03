const { EventEmitter } = require('events');

const EVENTS = Object.freeze({
  COMPONENT_DOWN: 'component.down',
  COMPONENT_DEGRADED: 'component.degraded',
  COMPONENT_RECOVERED: 'component.recovered',
  SERVICE_STATUS_CHANGED: 'service.status_changed',
  INCIDENT_CREATED: 'incident.created',
  INCIDENT_ACKNOWLEDGED: 'incident.acknowledged',
  INCIDENT_ESCALATED: 'incident.escalated',
  INCIDENT_RESOLVED: 'incident.resolved',
  HEAL_FAILED: 'heal.failed',
  REPORTS_SPIKE: 'reports.spike',
});

class PulseBus extends EventEmitter {
  safeOn(event, handler) {
    this.on(event, (payload) => {
      Promise.resolve()
        .then(() => handler(payload))
        .catch((err) => console.error(`Listener for "${event}" failed:`, err.message));
    });
  }
}

const bus = new PulseBus();
bus.setMaxListeners(50);

module.exports = { bus, EVENTS };
