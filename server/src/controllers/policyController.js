const { EscalationPolicy, Team } = require('../models');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const audit = require('../services/auditService');

const getPolicy = asyncHandler(async (req, res) => {
  const team = await Team.findById(req.params.teamId).select('name');
  if (!team) throw new AppError('Team not found', 404);
  const policy = await EscalationPolicy.findOne({ team: team._id });
  res.json({
    success: true,
    data: policy
      ? { team, levels: policy.levels, isDefault: false, updatedAt: policy.updatedAt }
      : { team, levels: EscalationPolicy.DEFAULT_LEVELS, isDefault: true },
  });
});

const updatePolicy = asyncHandler(async (req, res) => {
  const team = await Team.findById(req.params.teamId).select('name');
  if (!team) throw new AppError('Team not found', 404);
  const levels = req.body.levels.map((level) => ({ target: level.target, waitSeconds: Number(level.waitSeconds) }));

  const policy = await EscalationPolicy.findOneAndUpdate(
    { team: team._id },
    { $set: { levels } },
    { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true }
  );

  await audit.log({
    action: 'policy.updated',
    actor: req.user,
    message: `${req.user.name} updated the ${team.name} escalation policy: ${levels
      .map((l) => `${l.target.replace('_', ' ')} (${l.waitSeconds}s)`)
      .join(' -> ')}`,
  });

  res.json({ success: true, message: 'Escalation policy updated', data: { team, levels: policy.levels, isDefault: false } });
});

module.exports = { getPolicy, updatePolicy };
