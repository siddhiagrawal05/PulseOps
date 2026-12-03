const { AuditLog } = require('../models');
const asyncHandler = require('../utils/asyncHandler');
const assistant = require('../services/assistant');

const ask = asyncHandler(async (req, res) => {
  const history = Array.isArray(req.body.history)
    ? req.body.history.filter((t) => t && typeof t.content === 'string' && ['user', 'assistant'].includes(t.role))
    : [];
  const result = await assistant.ask(req.body.question.trim(), history);
  res.json({ success: true, data: result });
});

const examples = (req, res) => {
  res.json({ success: true, data: assistant.EXAMPLES });
};

const activity = asyncHandler(async (req, res) => {
  const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 20));
  const items = await AuditLog.find({ incident: { $ne: null } })
    .populate('incident', 'code title')
    .sort({ createdAt: -1 })
    .limit(limit);
  res.json({ success: true, count: items.length, data: items });
});

module.exports = { ask, examples, activity };
