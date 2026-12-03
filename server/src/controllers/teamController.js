const { Team, User, EscalationPolicy } = require('../models');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const audit = require('../services/auditService');

const TEAM_POPULATE = [
  { path: 'lead', select: 'name email role isActive' },
  { path: 'onCallRotation', select: 'name email role isActive' },
];

async function withMembers(teams) {
  const ids = teams.map((t) => t._id);
  const members = await User.find({ team: { $in: ids } })
    .select('name email role isActive team')
    .sort({ name: 1 });
  return teams.map((team) => {
    const json = team.toJSON();
    const current = team.currentOnCallId();
    json.members = members.filter((m) => String(m.team) === String(team._id));
    json.currentOnCall = current ? json.onCallRotation.find((u) => String(u._id) === String(current)) || null : null;
    return json;
  });
}

async function findTeam(id) {
  const team = await Team.findById(id).populate(TEAM_POPULATE);
  if (!team) throw new AppError('Team not found', 404);
  return team;
}

async function validateLead(leadId) {
  if (!leadId) return null;
  const lead = await User.findOne({ _id: leadId, isActive: true });
  if (!lead) throw new AppError('Lead user not found or inactive', 404);
  if (!['lead', 'admin'].includes(lead.role)) throw new AppError('Team lead must have the lead or admin role', 400);
  return lead;
}

const listTeams = asyncHandler(async (req, res) => {
  const teams = await Team.find().populate(TEAM_POPULATE).sort({ name: 1 });
  res.json({ success: true, count: teams.length, data: await withMembers(teams) });
});

const getTeam = asyncHandler(async (req, res) => {
  const team = await findTeam(req.params.id);
  const [data] = await withMembers([team]);
  res.json({ success: true, data });
});

const createTeam = asyncHandler(async (req, res) => {
  const { name, description, lead } = req.body;
  const leadUser = await validateLead(lead);
  const team = await Team.create({ name, description, lead: leadUser ? leadUser._id : null });
  if (leadUser && !leadUser.team) {
    leadUser.team = team._id;
    await leadUser.save();
  }
  await EscalationPolicy.create({ team: team._id, levels: EscalationPolicy.DEFAULT_LEVELS });
  await audit.log({ action: 'team.created', actor: req.user, message: `${req.user.name} created team ${team.name}` });
  const [data] = await withMembers([await findTeam(team._id)]);
  res.status(201).json({ success: true, message: 'Team created', data });
});

const updateTeam = asyncHandler(async (req, res) => {
  const team = await Team.findById(req.params.id);
  if (!team) throw new AppError('Team not found', 404);
  const { name, description, lead } = req.body;
  if (name !== undefined) team.name = name;
  if (description !== undefined) team.description = description;
  if (lead !== undefined) {
    const leadUser = await validateLead(lead);
    team.lead = leadUser ? leadUser._id : null;
  }
  await team.save();
  await audit.log({ action: 'team.updated', actor: req.user, message: `${req.user.name} updated team ${team.name}` });
  const [data] = await withMembers([await findTeam(team._id)]);
  res.json({ success: true, message: 'Team updated', data });
});

const getOnCall = asyncHandler(async (req, res) => {
  const team = await findTeam(req.params.id);
  const rotation = team.onCallRotation;
  const index = rotation.length ? team.onCallIndex % rotation.length : 0;
  res.json({
    success: true,
    data: {
      team: { _id: team._id, name: team.name },
      rotation,
      onCallIndex: index,
      current: rotation[index] || null,
      nextUp: rotation.length > 1 ? rotation[(index + 1) % rotation.length] : null,
    },
  });
});

const updateOnCall = asyncHandler(async (req, res) => {
  const team = await Team.findById(req.params.id);
  if (!team) throw new AppError('Team not found', 404);

  const isTeamLead = req.user.role === 'lead' && String(team.lead) === String(req.user._id);
  if (req.user.role !== 'admin' && !isTeamLead) {
    throw new AppError('Only an admin or the lead of this team can change its on-call rotation', 403);
  }

  const { rotation, onCallIndex } = req.body;
  if (rotation !== undefined) {
    const unique = [...new Set(rotation.map(String))];
    const users = await User.find({ _id: { $in: unique }, isActive: true });
    if (users.length !== unique.length) throw new AppError('Some users in the rotation do not exist or are inactive', 400);
    const outsider = users.find((u) => String(u.team) !== String(team._id));
    if (outsider) throw new AppError(`${outsider.name} is not a member of ${team.name}`, 400);
    const wrongRole = users.find((u) => !['engineer', 'lead'].includes(u.role));
    if (wrongRole) throw new AppError(`${wrongRole.name} must be an engineer or lead to be on call`, 400);
    team.onCallRotation = unique;
    team.onCallIndex = 0;
  }
  if (onCallIndex !== undefined) {
    if (!team.onCallRotation.length) throw new AppError('The rotation is empty', 400);
    if (onCallIndex < 0 || onCallIndex >= team.onCallRotation.length) throw new AppError('onCallIndex is out of range', 400);
    team.onCallIndex = onCallIndex;
  }
  await team.save();

  const populated = await findTeam(team._id);
  const current = populated.onCallRotation[populated.onCallIndex] || null;
  await audit.log({
    action: 'team.oncall_updated',
    actor: req.user,
    message: `${req.user.name} updated the ${team.name} on-call rotation. Now on call: ${current ? current.name : 'nobody'}`,
  });
  const [data] = await withMembers([populated]);
  res.json({ success: true, message: 'On-call rotation updated', data });
});

module.exports = { listTeams, getTeam, createTeam, updateTeam, getOnCall, updateOnCall };
