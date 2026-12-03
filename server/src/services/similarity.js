const { Incident } = require('../models');

const POPULATE = [
  { path: 'service', select: 'name' },
  { path: 'components', select: 'name' },
  { path: 'resolvedBy', select: 'name' },
];

const STOP_WORDS = new Set([
  'is',
  'on',
  'the',
  'a',
  'an',
  'down',
  'for',
  'of',
  'to',
  'and',
  'with',
  'are',
  'in',
  'users',
  'health',
  'check',
  'failed',
  'expected',
  'got',
  'connection',
  'refused',
  'reset',
  'server',
  'http',
  'every',
  'again',
  'after',
  'but',
]);
const MIN_CROSS_SERVICE_SCORE = 1.2;

function searchText(incident) {
  return `${incident.title} ${incident.description || ''}`
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((word) => word.length > 2 && !STOP_WORDS.has(word))
    .slice(0, 20)
    .join(' ');
}

function toResult(doc, incident, textScore = 0) {
  const shared = (doc.components || []).filter((c) =>
    (incident.components || []).some((ic) => String(ic._id || ic) === String(c._id))
  ).length;
  const sameService = String(doc.service && doc.service._id) === String(incident.service && (incident.service._id || incident.service));
  return {
    _id: doc._id,
    code: doc.code,
    title: doc.title,
    service: doc.service ? doc.service.name : null,
    components: (doc.components || []).map((c) => c.name),
    severity: doc.severity,
    source: doc.source,
    resolution: doc.resolution,
    resolutionNote: doc.resolutionNote,
    resolvedBy: doc.resolvedBy ? doc.resolvedBy.name : null,
    triggeredAt: doc.triggeredAt,
    durationMs: doc.resolvedAt ? doc.resolvedAt - doc.triggeredAt : null,
    matchScore: Number((textScore + (sameService ? 1 : 0) + shared * 0.75).toFixed(2)),
    reasons: [
      sameService && 'same service',
      shared && `${shared} shared component${shared > 1 ? 's' : ''}`,
      textScore > 0 && 'similar wording',
    ].filter(Boolean),
  };
}

async function findSimilar(incident, limit = 5) {
  const results = new Map();
  const text = searchText(incident);

  if (text) {
    const textMatches = await Incident.find(
      { $text: { $search: text }, _id: { $ne: incident._id }, status: 'resolved' },
      { score: { $meta: 'textScore' } }
    )
      .sort({ score: { $meta: 'textScore' } })
      .limit(15)
      .populate(POPULATE);
    textMatches.forEach((doc) => {
      const result = toResult(doc, incident, doc.get('score') || 0);
      const sameService = result.reasons.includes('same service');
      if (sameService || (doc.get('score') || 0) >= MIN_CROSS_SERVICE_SCORE) results.set(String(doc._id), result);
    });
  }

  if (results.size < limit) {
    const serviceId = incident.service && (incident.service._id || incident.service);
    const fallback = await Incident.find({
      _id: { $nin: [incident._id, ...[...results.keys()]] },
      service: serviceId,
      status: 'resolved',
    })
      .sort({ triggeredAt: -1 })
      .limit(limit)
      .populate(POPULATE);
    fallback.forEach((doc) => results.set(String(doc._id), toResult(doc, incident)));
  }

  return [...results.values()].sort((a, b) => b.matchScore - a.matchScore).slice(0, limit);
}

module.exports = { findSimilar };
