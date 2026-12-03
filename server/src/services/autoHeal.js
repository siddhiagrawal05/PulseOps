const config = require('../config/env');
const { Incident, Service } = require('../models');
const { bus, EVENTS } = require('../events/bus');
const { request } = require('../utils/httpClient');
const AppError = require('../utils/AppError');
const audit = require('./auditService');
const incidentService = require('./incidentService');

const RETRY_DELAY_MS = 3000;
const timers = new Map();

function clearTimer(incidentId) {
  const key = String(incidentId);
  if (timers.has(key)) {
    clearTimeout(timers.get(key));
    timers.delete(key);
  }
}

function schedule(incidentId, delayMs, fn) {
  clearTimer(incidentId);
  const handle = setTimeout(() => {
    timers.delete(String(incidentId));
    fn().catch((err) => console.error('Auto-heal step failed:', err.message));
  }, delayMs);
  if (handle.unref) handle.unref();
  timers.set(String(incidentId), handle);
}

async function sendRestart(service, reference) {
  const res = await request({
    url: service.autoHeal.healUrl,
    method: 'POST',
    headers: { 'x-heal-token': config.healToken },
    body: { reference },
    timeoutMs: 8000,
  });
  if (res.statusCode >= 300) {
    let reason = `HTTP ${res.statusCode}`;
    try {
      const parsed = JSON.parse(res.body);
      if (parsed.error) reason = parsed.error;
    } catch (err) {
      reason = `HTTP ${res.statusCode}`;
    }
    throw new Error(reason);
  }
  return res;
}

async function giveUpOrRetry(incidentId) {
  const incident = await Incident.findById(incidentId);
  if (!incident || incident.status !== 'auto_healing') return;
  const service = await Service.findById(incident.service);

  if (incident.autoHeal.attempts < service.autoHeal.maxAttempts) {
    schedule(incidentId, RETRY_DELAY_MS, () => attempt(incidentId));
    return;
  }

  await audit.log({
    incident,
    service,
    action: 'heal.failed',
    actorLabel: 'auto-heal',
    message: `Auto-heal gave up after ${incident.autoHeal.attempts} attempt${incident.autoHeal.attempts === 1 ? '' : 's'}. Paging a human.`,
  });
  bus.emit(EVENTS.HEAL_FAILED, incident);
}

async function verify(incidentId) {
  const incident = await Incident.findById(incidentId);
  if (!incident || incident.status !== 'auto_healing') return;
  await audit.log({
    incident,
    service: incident.service,
    action: 'heal.no_recovery',
    actorLabel: 'auto-heal',
    message: 'Service did not recover after the restart',
  });
  await giveUpOrRetry(incidentId);
}

async function attempt(incidentId) {
  const incident = await Incident.findById(incidentId);
  if (!incident || incident.status !== 'auto_healing') return;
  const service = await Service.findById(incident.service);
  const { maxAttempts, waitSeconds } = service.autoHeal;

  incident.autoHeal.attempts += 1;
  incident.autoHeal.lastAttemptAt = new Date();
  if (!incident.autoHeal.startedAt) incident.autoHeal.startedAt = new Date();
  await incident.save();
  const number = incident.autoHeal.attempts;

  await audit.log({
    incident,
    service,
    action: 'heal.attempt',
    actorLabel: 'auto-heal',
    message: `Auto-heal attempt ${number}/${maxAttempts}: sending restart command to ${service.name}`,
  });
  await incidentService.broadcast(incident);

  try {
    await sendRestart(service, incident.code);
    await audit.log({
      incident,
      service,
      action: 'heal.accepted',
      actorLabel: 'auto-heal',
      message: `Restart accepted. Waiting up to ${waitSeconds}s for health checks to recover`,
    });
    schedule(incidentId, waitSeconds * 1000, () => verify(incidentId));
  } catch (err) {
    await audit.log({
      incident,
      service,
      action: 'heal.error',
      actorLabel: 'auto-heal',
      message: `Restart attempt ${number} failed: ${err.message}`,
    });
    await giveUpOrRetry(incidentId);
  }
}

async function onRecovered(incident) {
  clearTimer(incident._id);
  const startedAt = incident.autoHeal.startedAt || incident.triggeredAt;
  const seconds = Math.max(1, Math.round((Date.now() - startedAt.getTime()) / 1000));
  const attempts = incident.autoHeal.attempts || 1;
  return incidentService.resolve(
    incident._id,
    null,
    `Auto-healed in ${seconds}s after ${attempts} restart${attempts === 1 ? '' : 's'}. No human action needed.`,
    'auto_healed'
  );
}

async function manualHeal(service, user) {
  if (!service.autoHeal || !service.autoHeal.healUrl) {
    throw new AppError('This service has no heal URL configured', 400);
  }
  const open = await Incident.findOne({ service: service._id, status: { $in: Incident.OPEN_STATUSES } });
  try {
    await sendRestart(service, open ? open.code : 'manual');
    if (open) {
      await audit.log({
        incident: open,
        service,
        action: 'heal.manual',
        actor: user,
        message: `${user.name} sent a manual restart command: accepted`,
      });
    }
    return { accepted: true, message: `Restart command sent to ${service.name}` };
  } catch (err) {
    if (open) {
      await audit.log({
        incident: open,
        service,
        action: 'heal.manual_failed',
        actor: user,
        message: `${user.name} sent a manual restart command: failed (${err.message})`,
      });
    }
    throw new AppError(`Restart failed: ${err.message}`, 502);
  }
}

const stopAll = () => {
  timers.forEach((handle) => clearTimeout(handle));
  timers.clear();
};

module.exports = { attempt, onRecovered, manualHeal, stopAll };
