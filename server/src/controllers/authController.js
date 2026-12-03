const QRCode = require('qrcode');
const config = require('../config/env');
const { User, Session } = require('../models');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const audit = require('../services/auditService');
const sessions = require('../services/sessionService');
const totp = require('../utils/totp');
const { REFRESH_COOKIE, signChallengeToken, verifyChallengeToken, verifyRefreshToken, hashToken } = require('../utils/tokens');

const MAX_FAILED_ATTEMPTS = 5;
const LOCK_MINUTES = 15;

async function recordFailedAttempt(user) {
  user.failedLoginAttempts = (user.failedLoginAttempts || 0) + 1;
  if (user.failedLoginAttempts >= MAX_FAILED_ATTEMPTS) {
    user.failedLoginAttempts = 0;
    user.lockUntil = new Date(Date.now() + LOCK_MINUTES * 60000);
    await user.save({ validateBeforeSave: false });
    await audit.log({
      action: 'auth.locked',
      actorLabel: 'security',
      message: `${user.name}'s account was locked for ${LOCK_MINUTES} minutes after ${MAX_FAILED_ATTEMPTS} failed sign-in attempts`,
    });
    throw new AppError(`Too many failed attempts. Your account is locked for ${LOCK_MINUTES} minutes.`, 423);
  }
  await user.save({ validateBeforeSave: false });
}

function ensureNotLocked(user) {
  if (user.isLocked()) {
    const minutes = Math.ceil((user.lockUntil.getTime() - Date.now()) / 60000);
    throw new AppError(`Too many failed attempts. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`, 423);
  }
}

async function completeLogin(user, req, res, { twoFactorVerified = false } = {}) {
  user.failedLoginAttempts = 0;
  user.lockUntil = null;
  user.lastLoginAt = new Date();
  await user.save({ validateBeforeSave: false });
  const { accessToken } = await sessions.createSession(user, req, res, { twoFactorVerified });
  await user.populate('team', 'name');
  return { accessToken, user };
}

function matchRecoveryCode(user, code) {
  const hashed = totp.hashRecoveryCode(code);
  const index = (user.twoFactor.recoveryCodes || []).indexOf(hashed);
  if (index === -1) return false;
  user.twoFactor.recoveryCodes.splice(index, 1);
  user.markModified('twoFactor.recoveryCodes');
  return true;
}

const authConfig = (req, res) => {
  res.json({ success: true, data: { registrationEnabled: config.allowRegistration } });
};

const register = asyncHandler(async (req, res) => {
  if (!config.allowRegistration) {
    throw new AppError('Self sign-up is turned off. Ask an admin to create an account for you.', 403);
  }
  const { name, email, password } = req.body;
  const user = await User.create({ name, email, password, role: 'stakeholder' });
  res.status(201).json({
    success: true,
    message: 'Account created. You have read-only stakeholder access until an admin changes your role.',
    data: user,
  });
});

const login = asyncHandler(async (req, res) => {
  const { email, password } = req.body;
  const user = await User.findOne({ email: email.toLowerCase().trim() }).select('+password +failedLoginAttempts');
  if (!user) throw new AppError('Invalid email or password', 401);
  ensureNotLocked(user);

  if (!(await user.matchPassword(password))) {
    await recordFailedAttempt(user);
    throw new AppError('Invalid email or password', 401);
  }
  if (!user.isActive) throw new AppError('Your account has been deactivated', 403);

  if (user.twoFactor && user.twoFactor.enabled) {
    user.failedLoginAttempts = 0;
    await user.save({ validateBeforeSave: false });
    return res.json({
      success: true,
      message: 'Enter the 6-digit code from your authenticator app',
      data: { twoFactorRequired: true, challengeToken: signChallengeToken(user) },
    });
  }

  const data = await completeLogin(user, req, res);
  return res.json({ success: true, message: 'Logged in successfully', data });
});

const verifyTwoFactor = asyncHandler(async (req, res) => {
  let payload;
  try {
    payload = verifyChallengeToken(req.body.challengeToken);
  } catch (err) {
    throw new AppError('Your sign-in attempt expired. Enter your password again.', 401);
  }

  const user = await User.findById(payload.sub).select('+twoFactor.secret +twoFactor.recoveryCodes +failedLoginAttempts');
  if (!user || !user.isActive) throw new AppError('Account not available', 401);
  if (!user.twoFactor.enabled) throw new AppError('Two-factor authentication is not enabled for this account', 400);
  ensureNotLocked(user);

  const code = String(req.body.code).trim();
  const validTotp = totp.verifyTotp(user.twoFactor.secret, code);
  const usedRecovery = !validTotp && matchRecoveryCode(user, code);
  if (!validTotp && !usedRecovery) {
    await recordFailedAttempt(user);
    throw new AppError('That code is not valid', 401);
  }

  const data = await completeLogin(user, req, res, { twoFactorVerified: true });
  if (usedRecovery) {
    await audit.log({
      action: 'auth.recovery_code_used',
      actor: user,
      message: `${user.name} signed in with a recovery code (${user.twoFactor.recoveryCodes.length} left)`,
    });
  }
  return res.json({
    success: true,
    message: 'Logged in successfully',
    data: { ...data, ...(usedRecovery && { recoveryCodesLeft: user.twoFactor.recoveryCodes.length }) },
  });
});

const refresh = asyncHandler(async (req, res) => {
  const token = req.cookies && req.cookies[REFRESH_COOKIE];
  if (!token) throw new AppError('No refresh token. Please log in.', 401);

  let payload;
  try {
    payload = verifyRefreshToken(token);
  } catch (err) {
    sessions.clearRefreshCookie(res);
    throw new AppError('Refresh token expired or invalid. Please log in again.', 401);
  }

  const session = payload.sid ? await Session.findById(payload.sid).select('+refreshTokenHash') : null;
  if (!session || session.revokedAt || session.expiresAt.getTime() < Date.now()) {
    sessions.clearRefreshCookie(res);
    throw new AppError('Your session has ended. Please sign in again.', 401);
  }

  if (session.refreshTokenHash !== hashToken(token)) {
    await sessions.revokeAllSessions(session.user, 'refresh_token_reuse');
    await audit.log({
      action: 'auth.token_reuse',
      actorLabel: 'security',
      actor: session.user,
      message: 'An old refresh token was reused. All sessions for this account were signed out as a precaution.',
    });
    sessions.clearRefreshCookie(res);
    throw new AppError('Refresh token was already used. All sessions were signed out for safety.', 401);
  }

  const user = await User.findById(session.user);
  if (!user || !user.isActive) {
    await sessions.revokeSession(session._id, 'account_unavailable');
    sessions.clearRefreshCookie(res);
    throw new AppError('Account not available', 401);
  }

  const accessToken = await sessions.rotateSession(session, user, res);
  await user.populate('team', 'name');
  res.json({ success: true, data: { accessToken, user } });
});

const logout = asyncHandler(async (req, res) => {
  const token = req.cookies && req.cookies[REFRESH_COOKIE];
  if (token) {
    try {
      const payload = verifyRefreshToken(token);
      if (payload.sid) await sessions.revokeSession(payload.sid, 'logout');
    } catch (err) {
      sessions.clearRefreshCookie(res);
    }
  }
  sessions.clearRefreshCookie(res);
  res.json({ success: true, message: 'Logged out' });
});

const me = asyncHandler(async (req, res) => {
  await req.user.populate('team', 'name');
  res.json({ success: true, data: req.user });
});

const listSessions = asyncHandler(async (req, res) => {
  const list = await Session.find(Session.activeFilter(req.user._id)).sort({ lastUsedAt: -1 });
  res.json({
    success: true,
    count: list.length,
    data: list.map((s) => ({
      _id: s._id,
      device: sessions.describeDevice(s.userAgent),
      userAgent: s.userAgent,
      ip: s.ip,
      createdAt: s.createdAt,
      lastUsedAt: s.lastUsedAt,
      expiresAt: s.expiresAt,
      twoFactorVerified: s.twoFactorVerified,
      current: String(s._id) === String(req.sessionId),
    })),
  });
});

const revokeSessionById = asyncHandler(async (req, res) => {
  const session = await Session.findOne({ _id: req.params.id, user: req.user._id, revokedAt: null });
  if (!session) throw new AppError('Session not found', 404);
  await sessions.revokeSession(session._id, 'revoked_by_user');
  const current = String(session._id) === String(req.sessionId);
  if (current) sessions.clearRefreshCookie(res);
  res.json({ success: true, message: current ? 'You have been signed out' : 'Device signed out', data: { current } });
});

const revokeOtherSessions = asyncHandler(async (req, res) => {
  const result = await sessions.revokeAllSessions(req.user._id, 'revoked_by_user', req.sessionId);
  await audit.log({
    action: 'auth.sessions_revoked',
    actor: req.user,
    message: `${req.user.name} signed out ${result.modifiedCount} other device${result.modifiedCount === 1 ? '' : 's'}`,
  });
  res.json({ success: true, message: `Signed out ${result.modifiedCount} other session(s)`, data: { revoked: result.modifiedCount } });
});

const changePassword = asyncHandler(async (req, res) => {
  const { currentPassword, newPassword } = req.body;
  const user = await User.findById(req.user._id).select('+password');
  if (!(await user.matchPassword(currentPassword))) throw new AppError('Current password is incorrect', 400);
  if (currentPassword === newPassword) throw new AppError('New password must be different from the current one', 400);
  user.password = newPassword;
  user.mustChangePassword = false;
  await user.save();
  const result = await sessions.revokeAllSessions(user._id, 'password_changed', req.sessionId);
  await audit.log({
    action: 'auth.password_changed',
    actor: user,
    message: `${user.name} changed their password and ${result.modifiedCount} other session(s) were signed out`,
  });
  res.json({ success: true, message: 'Password changed. Other devices have been signed out.' });
});

const setupTwoFactor = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id).select('+twoFactor.pendingSecret');
  if (user.twoFactor.enabled) throw new AppError('Two-factor authentication is already enabled', 409);
  const secret = totp.generateSecret();
  user.twoFactor.pendingSecret = secret;
  await user.save({ validateBeforeSave: false });
  const url = totp.otpauthUrl({ secret, label: user.email, issuer: 'PulseOps' });
  const qrCode = await QRCode.toDataURL(url, { margin: 1, width: 220 });
  res.json({
    success: true,
    message: 'Scan the QR code with Google Authenticator, Microsoft Authenticator or Authy, then enter the 6-digit code',
    data: { secret, otpauthUrl: url, qrCode },
  });
});

const enableTwoFactor = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id).select('+twoFactor.pendingSecret +twoFactor.secret +twoFactor.recoveryCodes');
  if (user.twoFactor.enabled) throw new AppError('Two-factor authentication is already enabled', 409);
  if (!user.twoFactor.pendingSecret) throw new AppError('Start the setup first', 400);
  if (!totp.verifyTotp(user.twoFactor.pendingSecret, req.body.code)) {
    throw new AppError('That code is not valid. Check that the time on your phone is correct and try again.', 400);
  }
  const recoveryCodes = totp.generateRecoveryCodes();
  user.twoFactor.enabled = true;
  user.twoFactor.secret = user.twoFactor.pendingSecret;
  user.twoFactor.pendingSecret = null;
  user.twoFactor.recoveryCodes = recoveryCodes.map(totp.hashRecoveryCode);
  user.twoFactor.enabledAt = new Date();
  await user.save({ validateBeforeSave: false });
  await audit.log({ action: 'auth.2fa_enabled', actor: user, message: `${user.name} enabled two-factor authentication` });
  res.json({
    success: true,
    message: 'Two-factor authentication is on. Save these recovery codes somewhere safe; each one works once.',
    data: { recoveryCodes },
  });
});

const disableTwoFactor = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id).select('+password +twoFactor.secret +twoFactor.recoveryCodes');
  if (!user.twoFactor.enabled) throw new AppError('Two-factor authentication is not enabled', 400);
  if (!(await user.matchPassword(req.body.password))) throw new AppError('Password is incorrect', 400);
  const code = String(req.body.code).trim();
  if (!totp.verifyTotp(user.twoFactor.secret, code) && !matchRecoveryCode(user, code)) {
    throw new AppError('That code is not valid', 400);
  }
  user.twoFactor = { enabled: false, secret: null, pendingSecret: null, recoveryCodes: [], enabledAt: null };
  await user.save({ validateBeforeSave: false });
  await audit.log({ action: 'auth.2fa_disabled', actor: user, message: `${user.name} turned off two-factor authentication` });
  res.json({ success: true, message: 'Two-factor authentication is off' });
});

const regenerateRecoveryCodes = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id).select('+twoFactor.secret +twoFactor.recoveryCodes');
  if (!user.twoFactor.enabled) throw new AppError('Two-factor authentication is not enabled', 400);
  if (!totp.verifyTotp(user.twoFactor.secret, req.body.code)) throw new AppError('That code is not valid', 400);
  const recoveryCodes = totp.generateRecoveryCodes();
  user.twoFactor.recoveryCodes = recoveryCodes.map(totp.hashRecoveryCode);
  user.markModified('twoFactor.recoveryCodes');
  await user.save({ validateBeforeSave: false });
  await audit.log({ action: 'auth.recovery_codes_regenerated', actor: user, message: `${user.name} generated new recovery codes` });
  res.json({ success: true, message: 'New recovery codes generated. The old ones no longer work.', data: { recoveryCodes } });
});

module.exports = {
  authConfig,
  register,
  login,
  verifyTwoFactor,
  refresh,
  logout,
  me,
  listSessions,
  revokeSessionById,
  revokeOtherSessions,
  changePassword,
  setupTwoFactor,
  enableTwoFactor,
  disableTwoFactor,
  regenerateRecoveryCodes,
};
