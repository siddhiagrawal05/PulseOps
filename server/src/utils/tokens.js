const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const config = require('../config/env');

const REFRESH_COOKIE = 'po_refresh';

const durationToMs = (value) => {
  const match = /^(\d+)([smhd])$/.exec(value);
  if (!match) return 7 * 24 * 60 * 60 * 1000;
  const units = { s: 1000, m: 60000, h: 3600000, d: 86400000 };
  return Number(match[1]) * units[match[2]];
};

const signAccessToken = (user, sessionId) =>
  jwt.sign(
    {
      sub: String(user._id),
      sid: String(sessionId),
      role: user.role,
      team: user.team ? String(user.team._id || user.team) : null,
    },
    config.jwt.accessSecret,
    { expiresIn: config.jwt.accessExpires }
  );

const signRefreshToken = (user, sessionId) =>
  jwt.sign({ sub: String(user._id), sid: String(sessionId), jti: crypto.randomUUID() }, config.jwt.refreshSecret, {
    expiresIn: config.jwt.refreshExpires,
  });

const signChallengeToken = (user) => jwt.sign({ sub: String(user._id), purpose: '2fa' }, config.jwt.accessSecret, { expiresIn: '5m' });

const verifyAccessToken = (token) => {
  const payload = jwt.verify(token, config.jwt.accessSecret);
  if (payload.purpose) throw new jwt.JsonWebTokenError('Wrong token type');
  return payload;
};

const verifyRefreshToken = (token) => jwt.verify(token, config.jwt.refreshSecret);

const verifyChallengeToken = (token) => {
  const payload = jwt.verify(token, config.jwt.accessSecret);
  if (payload.purpose !== '2fa') throw new jwt.JsonWebTokenError('Wrong token type');
  return payload;
};

const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');

const refreshCookieOptions = () => ({
  httpOnly: true,
  sameSite: 'lax',
  secure: config.env === 'production',
  path: '/api/auth',
  maxAge: durationToMs(config.jwt.refreshExpires),
});

module.exports = {
  REFRESH_COOKIE,
  durationToMs,
  signAccessToken,
  signRefreshToken,
  signChallengeToken,
  verifyAccessToken,
  verifyRefreshToken,
  verifyChallengeToken,
  hashToken,
  refreshCookieOptions,
};
