const config = require('../config/env');
const { Session } = require('../models');
const { REFRESH_COOKIE, durationToMs, signAccessToken, signRefreshToken, hashToken, refreshCookieOptions } = require('../utils/tokens');

function describeDevice(userAgent = '') {
  const ua = userAgent.toLowerCase();
  if (!ua) return 'Unknown device';
  let browser = 'Browser';
  if (ua.includes('edg/')) browser = 'Edge';
  else if (ua.includes('chrome/')) browser = 'Chrome';
  else if (ua.includes('firefox/')) browser = 'Firefox';
  else if (ua.includes('safari/')) browser = 'Safari';
  else if (ua.includes('postman')) browser = 'Postman';
  else if (ua.includes('curl')) browser = 'curl';
  else if (ua.includes('node')) browser = 'Node.js';
  let os = '';
  if (ua.includes('iphone') || ua.includes('ipad')) os = 'iOS';
  else if (ua.includes('android')) os = 'Android';
  else if (ua.includes('mac os')) os = 'macOS';
  else if (ua.includes('windows')) os = 'Windows';
  else if (ua.includes('linux')) os = 'Linux';
  return os ? `${browser} on ${os}` : browser;
}

function setRefreshCookie(res, token) {
  res.cookie(REFRESH_COOKIE, token, refreshCookieOptions());
}

function clearRefreshCookie(res) {
  const { maxAge, ...options } = refreshCookieOptions();
  res.clearCookie(REFRESH_COOKIE, options);
}

async function createSession(user, req, res, { twoFactorVerified = false } = {}) {
  const session = new Session({
    user: user._id,
    refreshTokenHash: 'pending',
    userAgent: String(req.headers['user-agent'] || '').slice(0, 300),
    ip: req.ip || '',
    expiresAt: new Date(Date.now() + durationToMs(config.jwt.refreshExpires)),
    twoFactorVerified,
  });
  const refreshToken = signRefreshToken(user, session._id);
  session.refreshTokenHash = hashToken(refreshToken);
  await session.save();
  setRefreshCookie(res, refreshToken);
  return { accessToken: signAccessToken(user, session._id), session };
}

async function rotateSession(session, user, res) {
  const refreshToken = signRefreshToken(user, session._id);
  session.refreshTokenHash = hashToken(refreshToken);
  session.lastUsedAt = new Date();
  await session.save();
  setRefreshCookie(res, refreshToken);
  return signAccessToken(user, session._id);
}

const revokeSession = (sessionId, reason) =>
  Session.updateOne({ _id: sessionId, revokedAt: null }, { $set: { revokedAt: new Date(), revokedReason: reason } });

const revokeAllSessions = (userId, reason, exceptSessionId = null) =>
  Session.updateMany(
    { user: userId, revokedAt: null, ...(exceptSessionId && { _id: { $ne: exceptSessionId } }) },
    { $set: { revokedAt: new Date(), revokedReason: reason } }
  );

const isSessionActive = (sessionId) => Session.exists({ _id: sessionId, revokedAt: null, expiresAt: { $gt: new Date() } });

module.exports = {
  describeDevice,
  clearRefreshCookie,
  createSession,
  rotateSession,
  revokeSession,
  revokeAllSessions,
  isSessionActive,
};
