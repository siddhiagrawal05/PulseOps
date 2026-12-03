const mongoose = require('mongoose');
const config = require('../config/env');
const { Incident, CheckResult, Service, Team } = require('../models');
const { computeSlo } = require('../services/reliability');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');

const daysAgo = (days) => new Date(Date.now() - days * 24 * 60 * 60 * 1000);
const clampDays = (value, fallback, max) => Math.min(max, Math.max(1, parseInt(value, 10) || fallback));
const diffIfPresent = (end, start) => ({ $cond: [{ $ifNull: [end, false] }, { $subtract: [end, start] }, null] });

const overview = asyncHandler(async (req, res) => {
  const days = clampDays(req.query.days, 30, 365);
  const since = daysAgo(days);

  const [result] = await Incident.aggregate([
    { $match: { triggeredAt: { $gte: since } } },
    {
      $facet: {
        totals: [
          {
            $group: {
              _id: null,
              total: { $sum: 1 },
              open: { $sum: { $cond: [{ $ne: ['$status', 'resolved'] }, 1, 0] } },
              autoHealed: { $sum: { $cond: [{ $eq: ['$resolution', 'auto_healed'] }, 1, 0] } },
              escalated: { $sum: { $cond: [{ $gt: ['$escalationLevel', 0] }, 1, 0] } },
              mttaMs: { $avg: diffIfPresent('$acknowledgedAt', '$triggeredAt') },
              mttrMs: { $avg: diffIfPresent('$resolvedAt', '$triggeredAt') },
            },
          },
        ],
        bySeverity: [{ $group: { _id: '$severity', count: { $sum: 1 } } }, { $sort: { _id: 1 } }],
        bySource: [{ $group: { _id: '$source', count: { $sum: 1 } } }, { $sort: { count: -1 } }],
        byStatus: [{ $group: { _id: '$status', count: { $sum: 1 } } }],
        perDay: [
          {
            $group: {
              _id: { $dateToString: { format: '%Y-%m-%d', date: '$triggeredAt', timezone: config.timezone } },
              count: { $sum: 1 },
              sev1: { $sum: { $cond: [{ $eq: ['$severity', 'SEV1'] }, 1, 0] } },
            },
          },
          { $sort: { _id: 1 } },
        ],
        topServices: [
          { $group: { _id: '$service', count: { $sum: 1 }, mttrMs: { $avg: diffIfPresent('$resolvedAt', '$triggeredAt') } } },
          { $sort: { count: -1 } },
          { $limit: 5 },
          { $lookup: { from: 'services', localField: '_id', foreignField: '_id', as: 'service' } },
          { $unwind: '$service' },
          { $project: { _id: 0, serviceId: '$_id', name: '$service.name', count: 1, mttrMs: 1 } },
        ],
      },
    },
  ]);

  const totals = result.totals[0] || { total: 0, open: 0, autoHealed: 0, escalated: 0, mttaMs: null, mttrMs: null };
  delete totals._id;

  const perDay = [];
  for (let i = days - 1; i >= 0; i -= 1) {
    const date = new Intl.DateTimeFormat('en-CA', { timeZone: config.timezone }).format(daysAgo(i));
    const hit = result.perDay.find((d) => d._id === date);
    perDay.push({ date, count: hit ? hit.count : 0, sev1: hit ? hit.sev1 : 0 });
  }

  const services = await Service.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]);

  res.json({
    success: true,
    data: {
      days,
      totals,
      bySeverity: result.bySeverity.map((s) => ({ severity: s._id, count: s.count })),
      bySource: result.bySource.map((s) => ({ source: s._id, count: s.count })),
      byStatus: result.byStatus.map((s) => ({ status: s._id, count: s.count })),
      perDay,
      topServices: result.topServices,
      serviceStatus: services.map((s) => ({ status: s._id, count: s.count })),
    },
  });
});

const uptimeAll = asyncHandler(async (req, res) => {
  const days = clampDays(req.query.days, 7, 7);
  const rows = await CheckResult.aggregate([
    { $match: { checkedAt: { $gte: daysAgo(days) } } },
    {
      $group: {
        _id: '$service',
        checks: { $sum: 1 },
        ok: { $sum: { $cond: ['$ok', 1, 0] } },
        avgResponseMs: { $avg: { $cond: ['$ok', '$responseTimeMs', null] } },
      },
    },
    { $lookup: { from: 'services', localField: '_id', foreignField: '_id', as: 'service' } },
    { $unwind: '$service' },
    {
      $project: {
        _id: 0,
        serviceId: '$_id',
        name: '$service.name',
        status: '$service.status',
        checks: 1,
        uptimePercent: { $round: [{ $multiply: [{ $divide: ['$ok', '$checks'] }, 100] }, 3] },
        avgResponseMs: { $round: ['$avgResponseMs', 0] },
      },
    },
    { $sort: { name: 1 } },
  ]);
  res.json({ success: true, data: { days, services: rows } });
});

const serviceUptime = asyncHandler(async (req, res) => {
  const days = clampDays(req.query.days, 7, 7);
  const service = await Service.findById(req.params.id).select('name slug status');
  if (!service) throw new AppError('Service not found', 404);

  const [byDay, byComponent] = await Promise.all([
    CheckResult.aggregate([
      { $match: { service: service._id, checkedAt: { $gte: daysAgo(days) } } },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m-%d', date: '$checkedAt', timezone: config.timezone } },
          checks: { $sum: 1 },
          ok: { $sum: { $cond: ['$ok', 1, 0] } },
          avgResponseMs: { $avg: '$responseTimeMs' },
          p95: { $percentile: { input: '$responseTimeMs', p: [0.95], method: 'approximate' } },
        },
      },
      { $sort: { _id: 1 } },
    ]),
    CheckResult.aggregate([
      { $match: { service: service._id, checkedAt: { $gte: daysAgo(days) } } },
      {
        $group: {
          _id: '$component',
          checks: { $sum: 1 },
          ok: { $sum: { $cond: ['$ok', 1, 0] } },
          avgResponseMs: { $avg: '$responseTimeMs' },
        },
      },
      { $lookup: { from: 'components', localField: '_id', foreignField: '_id', as: 'component' } },
      { $unwind: '$component' },
      {
        $project: {
          _id: 0,
          componentId: '$_id',
          name: '$component.name',
          status: '$component.status',
          checks: 1,
          uptimePercent: { $round: [{ $multiply: [{ $divide: ['$ok', '$checks'] }, 100] }, 3] },
          avgResponseMs: { $round: ['$avgResponseMs', 0] },
        },
      },
      { $sort: { name: 1 } },
    ]),
  ]);

  res.json({
    success: true,
    data: {
      service,
      days,
      byDay: byDay.map((d) => ({
        date: d._id,
        checks: d.checks,
        uptimePercent: Number(((d.ok / d.checks) * 100).toFixed(3)),
        avgResponseMs: Math.round(d.avgResponseMs || 0),
        p95ResponseMs: d.p95 && d.p95[0] !== null ? Math.round(d.p95[0]) : null,
      })),
      byComponent,
    },
  });
});

const teamPerformance = asyncHandler(async (req, res) => {
  const days = clampDays(req.query.days, 30, 365);
  const team = await Team.findById(req.params.id).select('name');
  if (!team) throw new AppError('Team not found', 404);

  const responders = await Incident.aggregate([
    {
      $match: {
        team: new mongoose.Types.ObjectId(req.params.id),
        triggeredAt: { $gte: daysAgo(days) },
        acknowledgedBy: { $exists: true },
      },
    },
    {
      $group: {
        _id: '$acknowledgedBy',
        handled: { $sum: 1 },
        avgAckMs: { $avg: diffIfPresent('$acknowledgedAt', '$triggeredAt') },
        avgResolveMs: { $avg: diffIfPresent('$resolvedAt', '$triggeredAt') },
        sev1: { $sum: { $cond: [{ $eq: ['$severity', 'SEV1'] }, 1, 0] } },
      },
    },
    { $lookup: { from: 'users', localField: '_id', foreignField: '_id', as: 'user' } },
    { $unwind: '$user' },
    { $project: { _id: 0, userId: '$_id', name: '$user.name', role: '$user.role', handled: 1, avgAckMs: 1, avgResolveMs: 1, sev1: 1 } },
    { $sort: { handled: -1 } },
  ]);

  res.json({ success: true, data: { team, days, responders } });
});

const slo = asyncHandler(async (req, res) => {
  const days = clampDays(req.query.days, 30, 90);
  res.json({ success: true, data: { days, services: await computeSlo({ days }) } });
});

const latency = asyncHandler(async (req, res) => {
  const hours = Math.min(168, Math.max(1, parseInt(req.query.hours, 10) || 24));
  const service = await Service.findById(req.params.id).select('name slug');
  if (!service) throw new AppError('Service not found', 404);

  const rows = await CheckResult.aggregate([
    {
      $match: {
        service: service._id,
        ok: true,
        responseTimeMs: { $ne: null },
        checkedAt: { $gte: new Date(Date.now() - hours * 60 * 60 * 1000) },
      },
    },
    {
      $group: {
        _id: { $dateTrunc: { date: '$checkedAt', unit: hours > 48 ? 'day' : 'hour', timezone: config.timezone } },
        percentiles: { $percentile: { input: '$responseTimeMs', p: [0.5, 0.95, 0.99], method: 'approximate' } },
        avg: { $avg: '$responseTimeMs' },
        samples: { $sum: 1 },
      },
    },
    { $sort: { _id: 1 } },
    {
      $project: {
        _id: 0,
        bucket: '$_id',
        p50: { $round: [{ $arrayElemAt: ['$percentiles', 0] }, 0] },
        p95: { $round: [{ $arrayElemAt: ['$percentiles', 1] }, 0] },
        p99: { $round: [{ $arrayElemAt: ['$percentiles', 2] }, 0] },
        avg: { $round: ['$avg', 0] },
        samples: 1,
      },
    },
  ]);

  res.json({ success: true, data: { service, hours, unit: hours > 48 ? 'day' : 'hour', points: rows } });
});

module.exports = { overview, uptimeAll, serviceUptime, teamPerformance, slo, latency };
