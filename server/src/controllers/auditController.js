const { AuditLog } = require('../models');
const asyncHandler = require('../utils/asyncHandler');

const listAuditLogs = asyncHandler(async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || 50));
  const filter = {};
  if (req.query.action) filter.action = new RegExp(`^${String(req.query.action).replace(/[^a-z_.]/gi, '')}`);
  if (req.query.incident) filter.incident = req.query.incident;
  if (req.query.actor) filter.actor = req.query.actor;

  const [items, total] = await Promise.all([
    AuditLog.find(filter)
      .populate('incident', 'code title')
      .populate('service', 'name')
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    AuditLog.countDocuments(filter),
  ]);

  res.json({ success: true, data: { items, total, page, pages: Math.ceil(total / limit) || 1, limit } });
});

module.exports = { listAuditLogs };
