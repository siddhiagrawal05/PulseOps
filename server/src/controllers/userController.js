const { User, Team } = require('../models');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const audit = require('../services/auditService');
const { revokeAllSessions } = require('../services/sessionService');

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

async function detachFromTeam(userId, teamId) {
  if (!teamId) return;
  await Team.updateOne({ _id: teamId }, { $pull: { onCallRotation: userId } });
  await Team.updateOne({ _id: teamId, lead: userId }, { $set: { lead: null } });
}

async function ensureTeam(teamId) {
  if (!teamId) return null;
  const team = await Team.findById(teamId);
  if (!team) throw new AppError('Team not found', 404);
  return team;
}

const listUsers = asyncHandler(async (req, res) => {
  const { role, team, active, q } = req.query;
  const filter = {};
  if (role) filter.role = { $in: String(role).split(',') };
  if (team) filter.team = team;
  if (active === 'true') filter.isActive = true;
  if (active === 'false') filter.isActive = false;
  if (q) {
    const pattern = new RegExp(escapeRegex(String(q)), 'i');
    filter.$or = [{ name: pattern }, { email: pattern }];
  }
  const users = await User.find(filter).populate('team', 'name').sort({ name: 1 });
  res.json({ success: true, count: users.length, data: users });
});

const getUser = asyncHandler(async (req, res) => {
  const user = await User.findById(req.params.id).populate('team', 'name');
  if (!user) throw new AppError('User not found', 404);
  res.json({ success: true, data: user });
});

const createUser = asyncHandler(async (req, res) => {
  const { name, email, password, role, team } = req.body;
  await ensureTeam(team);
  const user = await User.create({ name, email, password, role, team: team || null, mustChangePassword: true });
  await audit.log({
    action: 'user.created',
    actor: req.user,
    message: `${req.user.name} created ${role} account for ${user.name} (${user.email}) with a temporary password`,
  });
  await user.populate('team', 'name');
  res
    .status(201)
    .json({ success: true, message: 'User created. They must change the temporary password when they first sign in.', data: user });
});

const updateUser = asyncHandler(async (req, res) => {
  const user = await User.findById(req.params.id);
  if (!user) throw new AppError('User not found', 404);

  const isSelf = String(user._id) === String(req.user._id);
  const { name, role, team, isActive, password, resetTwoFactor, unlock } = req.body;

  if (isSelf && role !== undefined && role !== user.role) {
    throw new AppError('You cannot change your own role', 400);
  }
  if (isSelf && isActive === false) {
    throw new AppError('You cannot deactivate your own account', 400);
  }

  const previousTeam = user.team ? String(user.team) : null;
  const changes = [];

  if (name !== undefined) user.name = name;
  if (role !== undefined && role !== user.role) {
    changes.push(`role ${user.role} -> ${role}`);
    user.role = role;
  }
  if (team !== undefined) {
    await ensureTeam(team);
    user.team = team || null;
  }
  if (isActive !== undefined && isActive !== user.isActive) {
    changes.push(isActive ? 'reactivated' : 'deactivated');
    user.isActive = isActive;
  }
  if (password) {
    user.password = password;
    user.mustChangePassword = true;
    changes.push('password reset (must change on next sign-in)');
  }
  if (resetTwoFactor && user.twoFactor && user.twoFactor.enabled) {
    user.twoFactor = { enabled: false, secret: null, pendingSecret: null, recoveryCodes: [], enabledAt: null };
    changes.push('two-factor authentication reset');
  }
  if (unlock && user.lockUntil) {
    user.lockUntil = null;
    changes.push('account unlocked');
  }

  await user.save();

  if (isActive === false || password || resetTwoFactor) {
    await revokeAllSessions(user._id, 'changed_by_admin');
  }

  const newTeam = user.team ? String(user.team) : null;
  const leftTeam = previousTeam && previousTeam !== newTeam;
  const cannotBeOnCall = !user.isActive || ['stakeholder', 'admin'].includes(user.role);
  if (leftTeam || cannotBeOnCall) await detachFromTeam(user._id, previousTeam);

  if (changes.length) {
    await audit.log({
      action: 'user.updated',
      actor: req.user,
      message: `${req.user.name} updated ${user.name}: ${changes.join(', ')}`,
    });
  }

  await user.populate('team', 'name');
  res.json({ success: true, message: 'User updated', data: user });
});

const deleteUser = asyncHandler(async (req, res) => {
  const user = await User.findById(req.params.id);
  if (!user) throw new AppError('User not found', 404);
  if (String(user._id) === String(req.user._id)) throw new AppError('You cannot delete your own account', 400);

  await detachFromTeam(user._id, user.team);
  await user.deleteOne();
  await audit.log({
    action: 'user.deleted',
    actor: req.user,
    message: `${req.user.name} deleted the account of ${user.name} (${user.email})`,
  });
  res.json({ success: true, message: 'User deleted' });
});

module.exports = { listUsers, getUser, createUser, updateUser, deleteUser };
