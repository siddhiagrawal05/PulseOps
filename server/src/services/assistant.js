const { Incident, Team } = require('../models');
const { computeSlo } = require('./reliability');
const ai = require('./ai');

const DAY = 24 * 60 * 60 * 1000;

const formatDuration = (ms) => {
  if (ms === null || ms === undefined) return 'n/a';
  const minutes = Math.round(ms / 60000);
  if (minutes < 1) return `${Math.max(1, Math.round(ms / 1000))}s`;
  if (minutes < 120) return `${minutes} min`;
  return `${(minutes / 60).toFixed(1)} h`;
};

const average = (values) => (values.length ? values.reduce((sum, v) => sum + v, 0) / values.length : null);

function summarise(incidents) {
  const acks = incidents.filter((i) => i.acknowledgedAt).map((i) => i.acknowledgedAt - i.triggeredAt);
  const fixes = incidents.filter((i) => i.resolvedAt).map((i) => i.resolvedAt - i.triggeredAt);
  return {
    count: incidents.length,
    sev1: incidents.filter((i) => i.severity === 'SEV1').length,
    autoHealed: incidents.filter((i) => i.resolution === 'auto_healed').length,
    mttaMs: average(acks),
    mttrMs: average(fixes),
  };
}

async function buildSnapshot() {
  const now = Date.now();
  const [recent, open, teams, slo] = await Promise.all([
    Incident.find({ triggeredAt: { $gte: new Date(now - 30 * DAY) } })
      .populate('service', 'name slug')
      .sort({ triggeredAt: -1 })
      .limit(200),
    Incident.find({ status: { $in: Incident.OPEN_STATUSES } })
      .populate('service', 'name slug')
      .populate('assignedTo', 'name')
      .sort({ triggeredAt: -1 }),
    Team.find().populate('onCallRotation', 'name').populate('lead', 'name').sort({ name: 1 }),
    computeSlo({ days: 30 }),
  ]);

  const within = (days) => recent.filter((i) => now - i.triggeredAt.getTime() <= days * DAY);
  const serviceNames = [...new Set(recent.map((i) => i.service && i.service.name).filter(Boolean)), ...slo.map((s) => s.name)];
  const services = [...new Set(serviceNames)].map((name) => {
    const list = recent.filter((i) => i.service && i.service.name === name);
    const sloRow = slo.find((s) => s.name === name);
    return {
      name,
      slug: sloRow ? sloRow.slug : null,
      status: sloRow ? sloRow.status : null,
      last30Days: summarise(list),
      last7Days: list.filter((i) => now - i.triggeredAt.getTime() <= 7 * DAY).length,
      today: list.filter((i) => now - i.triggeredAt.getTime() <= DAY).length,
      open: list.filter((i) => i.status !== 'resolved').length,
    };
  });

  return {
    generatedAt: new Date(now).toISOString(),
    totals: { today: within(1).length, last7Days: within(7).length, last30Days: summarise(recent) },
    openIncidents: open.map((i) => ({
      code: i.code,
      title: i.title,
      service: i.service ? i.service.name : null,
      severity: i.severity,
      status: i.status,
      assignedTo: i.assignedTo ? i.assignedTo.name : null,
      openForMs: now - i.triggeredAt.getTime(),
    })),
    onCall: teams.map((t) => {
      const rotation = t.onCallRotation || [];
      const current = rotation.length ? rotation[t.onCallIndex % rotation.length] : null;
      return { team: t.name, onCall: current ? current.name : null, lead: t.lead ? t.lead.name : null };
    }),
    services,
    slo: slo.map((s) => ({
      service: s.name,
      target: s.target,
      availability: s.availability,
      errorBudgetRemaining: s.errorBudgetRemaining,
      budgetStatus: s.budgetStatus,
    })),
    recentIncidents: recent.slice(0, 40).map((i) => ({
      code: i.code,
      title: i.title,
      service: i.service ? i.service.name : null,
      severity: i.severity,
      status: i.status,
      source: i.source,
      resolution: i.resolution,
      triggeredAt: i.triggeredAt,
      durationMs: i.resolvedAt ? i.resolvedAt - i.triggeredAt : null,
    })),
  };
}

const EXAMPLES = [
  'Who is on call right now?',
  'What is broken right now?',
  'What is our MTTR this month?',
  'How many incidents did PixelGram have this week?',
  'Which service is the least reliable?',
  'How much error budget is left?',
];

function findService(question, snapshot) {
  const q = question.toLowerCase();
  return snapshot.services.find((s) => {
    const name = s.name.toLowerCase();
    return q.includes(name) || q.includes(name.split(' ')[0]) || (s.slug && q.includes(s.slug.replace(/-/g, ' ')));
  });
}

function rulesAnswer(question, snapshot) {
  const q = question.toLowerCase();
  const service = findService(question, snapshot);
  const list = (items) => items.map((line) => `• ${line}`).join('\n');

  if (/on.?call|who.*(paged|responsible|owns)/.test(q)) {
    return {
      answer: `On call right now:\n${list(snapshot.onCall.map((t) => `${t.team}: ${t.onCall || 'nobody'} (lead: ${t.lead || 'none'})`))}`,
    };
  }

  if (/open|active|ongoing|right now|currently|broken|happening/.test(q)) {
    if (!snapshot.openIncidents.length) return { answer: 'There are no open incidents. Everything is running normally.' };
    return {
      answer: `${snapshot.openIncidents.length} open incident(s):\n${list(
        snapshot.openIncidents.map(
          (i) =>
            `${i.code} ${i.severity} · ${i.title} · ${i.status} · ${i.assignedTo || 'unassigned'} · open ${formatDuration(i.openForMs)}`
        )
      )}`,
      sources: snapshot.openIncidents.map((i) => i.code),
    };
  }

  if (/slo|error budget|budget|availability|uptime|sla/.test(q)) {
    const rows = snapshot.slo.filter((s) => !service || s.service === service.name);
    return {
      answer: `SLO status over the last 30 days:\n${list(
        rows.map((s) =>
          s.availability === null
            ? `${s.service}: no data yet (target ${s.target}%)`
            : `${s.service}: ${s.availability}% available vs ${s.target}% target, ${
                s.errorBudgetRemaining <= 0
                  ? `error budget exhausted (overspent by ${Math.abs(s.errorBudgetRemaining).toFixed(0)}%)`
                  : `${s.errorBudgetRemaining}% of error budget left (${s.budgetStatus.replace('_', ' ')})`
              }`
        )
      )}`,
    };
  }

  if (/mtta|acknowledg|respond/.test(q)) {
    const stats = service ? service.last30Days : snapshot.totals.last30Days;
    return {
      answer: `Mean time to acknowledge${service ? ` for ${service.name}` : ''} over the last 30 days: ${formatDuration(stats.mttaMs)}.`,
    };
  }

  if (/mttr|resolve|fix|recover|how long/.test(q)) {
    if (service)
      return {
        answer: `Mean time to resolve for ${service.name} over the last 30 days: ${formatDuration(service.last30Days.mttrMs)} across ${service.last30Days.count} incident(s).`,
      };
    return {
      answer: `Mean time to resolve over the last 30 days: ${formatDuration(snapshot.totals.last30Days.mttrMs)}.\n${list(
        snapshot.services.map((s) => `${s.name}: ${formatDuration(s.last30Days.mttrMs)} (${s.last30Days.count} incidents)`)
      )}`,
    };
  }

  if (/worst|noisiest|most incidents|least reliable|unreliable|problem/.test(q)) {
    const ranked = [...snapshot.services].sort((a, b) => b.last30Days.count - a.last30Days.count);
    if (!ranked.length) return { answer: 'No incidents in the last 30 days.' };
    const top = ranked[0];
    return {
      answer: `${top.name} had the most incidents in the last 30 days: ${top.last30Days.count} (${top.last30Days.sev1} SEV1), with an MTTR of ${formatDuration(top.last30Days.mttrMs)}.`,
    };
  }

  if (/auto.?heal/.test(q)) {
    const t = snapshot.totals.last30Days;
    const pct = t.count ? Math.round((t.autoHealed / t.count) * 100) : 0;
    return { answer: `${t.autoHealed} of ${t.count} incidents in the last 30 days were auto-healed (${pct}%), with no human needed.` };
  }

  if (/how many|count|number of/.test(q)) {
    const period = /today/.test(q) ? 'today' : /week|7 days/.test(q) ? 'last7Days' : 'last30Days';
    const label = { today: 'today', last7Days: 'in the last 7 days', last30Days: 'in the last 30 days' }[period];
    if (service) {
      const count = period === 'today' ? service.today : period === 'last7Days' ? service.last7Days : service.last30Days.count;
      return { answer: `${service.name} had ${count} incident(s) ${label}.` };
    }
    const count = period === 'last30Days' ? snapshot.totals.last30Days.count : snapshot.totals[period];
    return { answer: `There were ${count} incident(s) ${label}.` };
  }

  if (/last|latest|recent/.test(q)) {
    const items = snapshot.recentIncidents.filter((i) => !service || i.service === service.name).slice(0, 5);
    return {
      answer: items.length
        ? `Most recent incidents:\n${list(items.map((i) => `${i.code} ${i.severity} · ${i.title} · ${i.status}`))}`
        : 'No recent incidents.',
      sources: items.map((i) => i.code),
    };
  }

  if (service) {
    const s = service.last30Days;
    return {
      answer: `${service.name} is ${String(service.status || 'unknown').replace('_', ' ')}. Last 30 days: ${s.count} incident(s), ${s.sev1} SEV1, MTTR ${formatDuration(
        s.mttrMs
      )}, ${s.autoHealed} auto-healed. ${service.open} open right now.`,
    };
  }

  return { answer: `I can answer questions about incidents, on-call, reliability and SLOs. Try:\n${list(EXAMPLES)}` };
}

async function ask(question, history = []) {
  const snapshot = await buildSnapshot();
  const fromAi = await ai.answerQuestion(question, snapshot, history);
  const result = fromAi || { ...rulesAnswer(question, snapshot), generatedBy: 'rules-engine' };
  const codes = result.sources || [...new Set((result.answer.match(/INC-\d+/g) || []).slice(0, 10))];
  return { answer: result.answer, generatedBy: result.generatedBy, sources: codes };
}

module.exports = { ask, buildSnapshot, rulesAnswer, EXAMPLES };
