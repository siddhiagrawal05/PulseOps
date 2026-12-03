const { Incident, Team, User, EscalationPolicy } = require('../models');
const { bus, EVENTS } = require('../events/bus');
const { emitToUser } = require('../sockets');
const audit = require('./auditService');
const incidentService = require('./incidentService');

const TARGET_LABELS = { on_call: 'on-call engineer', team_lead: 'team lead', admin: 'admin' };
const SWEEP_INTERVAL_MS = 5000;

let timer = null;
let sweeping = false;

const formatWait = (seconds) => (seconds < 120 ? `${seconds}s` : `${Math.round(seconds / 60)} min`);

async function getLevels(teamId) {
  const policy = await EscalationPolicy.findOne({ team: teamId });
  return policy && policy.levels.length ? policy.levels : EscalationPolicy.DEFAULT_LEVELS;
}

async function findTarget(target, team) {
  if (target === 'on_call' && team) {
    const onCallId = team.currentOnCallId();
    if (onCallId) {
      const user = await User.findOne({ _id: onCallId, isActive: true });
      if (user) return user;
    }
  }
  if ((target === 'team_lead' || target === 'on_call') && team && team.lead) {
    const lead = await User.findOne({ _id: team.lead, isActive: true });
    if (lead) return lead;
  }
  return User.findOne({ role: 'admin', isActive: true }).sort({ createdAt: 1 });
}

async function page(incidentId, level = 0) {
  const incident = await Incident.findById(incidentId);
  if (!incident || !['triggered', 'auto_healing'].includes(incident.status)) return null;

  const team = await Team.findById(incident.team);
  const levels = await getLevels(incident.team);
  const index = Math.min(level, levels.length - 1);
  const step = levels[index];
  const target = await findTarget(step.target, team);
  const hasNextLevel = index < levels.length - 1;

  incident.status = 'triggered';
  incident.escalationLevel = index;
  incident.assignedTo = target ? target._id : null;
  incident.nextEscalationAt = hasNextLevel ? new Date(Date.now() + step.waitSeconds * 1000) : null;
  await incident.save();

  const verb = index === 0 ? 'Paged' : 'Escalated to';
  const followUp = hasNextLevel
    ? `. Escalates in ${formatWait(step.waitSeconds)} if not acknowledged`
    : '. This is the final escalation level';
  const message = target ? `${verb} ${target.name} (${TARGET_LABELS[step.target]})${followUp}` : 'No active responder found to page';

  await audit.log({
    incident,
    service: incident.service,
    action: index === 0 ? 'incident.paged' : 'incident.escalated',
    actorLabel: 'escalation-engine',
    message,
    meta: { level: index, target: step.target, userId: target ? target._id : null },
  });

  const populated = await incidentService.broadcast(incident);
  if (target && populated) {
    emitToUser(target._id, 'page', {
      incident: populated.toJSON(),
      level: index,
      reason: index === 0 ? 'paged' : 'escalated',
    });
  }
  if (index > 0) bus.emit(EVENTS.INCIDENT_ESCALATED, incident);
  return populated;
}

async function sweep() {
  if (sweeping) return;
  sweeping = true;
  try {
    const due = await Incident.find({
      status: 'triggered',
      nextEscalationAt: { $ne: null, $lte: new Date() },
    }).select('_id escalationLevel');
    for (const incident of due) {
      await page(incident._id, incident.escalationLevel + 1);
    }
  } catch (err) {
    console.error('Escalation sweep failed:', err.message);
  } finally {
    sweeping = false;
  }
}

function start() {
  if (timer) return;
  timer = setInterval(sweep, SWEEP_INTERVAL_MS);
}

function stop() {
  if (timer) clearInterval(timer);
  timer = null;
}

module.exports = { page, sweep, start, stop, getLevels, findTarget };
