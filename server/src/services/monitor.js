const { Component, CheckResult, Maintenance } = require('../models');
const { bus, EVENTS } = require('../events/bus');
const { emitOps } = require('../sockets');
const { refreshServiceStatus } = require('./serviceStatus');
const { runProbe } = require('./probes');

const TICK_MS = 2000;

let timer = null;
let ticking = false;

async function checkComponent(component) {
  const result = await runProbe(component);
  const { ok, statusCode = null, responseTimeMs = null, error = null } = result;

  await CheckResult.create({
    component: component._id,
    service: component.service,
    ok,
    statusCode,
    responseTimeMs,
    error,
  });

  const previous = component.status;
  let next = previous;
  if (ok) {
    component.consecutiveFailures = 0;
    const slow = result.degraded || (responseTimeMs !== null && responseTimeMs > component.degradedThresholdMs);
    next = slow ? 'degraded' : 'operational';
  } else {
    component.consecutiveFailures += 1;
    if (component.consecutiveFailures >= component.failureThreshold) next = 'down';
  }

  if (result.ssl) {
    component.sslExpiresAt = result.ssl.expiresAt;
    component.sslDaysLeft = result.ssl.daysLeft;
    component.sslIssuer = result.ssl.issuer;
  }

  const stillSuppressed = next === 'down' && previous === 'down' && component.alertSuppressed;
  if (next !== 'down') component.alertSuppressed = false;

  component.status = next;
  component.lastCheckedAt = new Date();
  component.lastResponseTimeMs = responseTimeMs;
  component.lastStatusCode = statusCode;
  component.lastError = ok ? (result.degraded && result.ssl ? `Certificate expires in ${result.ssl.daysLeft} day(s)` : null) : error;
  component.nextCheckAt = new Date(Date.now() + component.intervalSeconds * 1000);
  await component.save();

  emitOps('component:checked', {
    _id: component._id,
    service: component.service,
    name: component.name,
    type: component.type,
    status: next,
    ok,
    statusCode,
    responseTimeMs,
    error,
    checkedAt: component.lastCheckedAt,
    sslDaysLeft: component.sslDaysLeft,
    lastHeartbeatAt: component.lastHeartbeatAt,
  });

  if (previous !== next) {
    await refreshServiceStatus(component.service);
    if (next === 'down') bus.emit(EVENTS.COMPONENT_DOWN, { component, error });
    else if (previous === 'down') bus.emit(EVENTS.COMPONENT_RECOVERED, { component });
    else if (next === 'degraded') bus.emit(EVENTS.COMPONENT_DEGRADED, { component, responseTimeMs, error: component.lastError });
  } else if (stillSuppressed && !(await Maintenance.findActive(component.service, component._id))) {
    bus.emit(EVENTS.COMPONENT_DOWN, { component, error, afterMaintenance: true });
  }

  return { ok, statusCode, responseTimeMs, error, status: next };
}

async function tick() {
  if (ticking) return;
  ticking = true;
  try {
    const due = await Component.find({ isPaused: false, nextCheckAt: { $lte: new Date() } }).limit(100);
    await Promise.all(
      due.map((component) => checkComponent(component).catch((err) => console.error(`Check failed for ${component.name}:`, err.message)))
    );
  } catch (err) {
    console.error('Monitor tick failed:', err.message);
  } finally {
    ticking = false;
  }
}

async function start() {
  if (timer) return;
  await Component.updateMany({}, { $set: { nextCheckAt: new Date() } });
  timer = setInterval(tick, TICK_MS);
  console.log('Uptime monitor started');
}

function stop() {
  if (timer) clearInterval(timer);
  timer = null;
}

module.exports = { start, stop, tick, checkComponent };
