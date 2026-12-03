const mongoose = require('mongoose');
const { User } = require('../models');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const { verifyAccessToken } = require('../utils/tokens');
const { isSessionActive } = require('../services/sessionService');

const protect = asyncHandler(async (req, res, next) => {
  const header = req.headers.authorization || '';
  const [scheme, token] = header.split(' ');
  if (scheme !== 'Bearer' || !token) {
    throw new AppError('Authentication required. Send a Bearer access token.', 401);
  }

  let payload;
  try {
    payload = verifyAccessToken(token);
  } catch (err) {
    throw new AppError(err.name === 'TokenExpiredError' ? 'Access token expired' : 'Invalid access token', 401);
  }

  if (!payload.sid || !mongoose.isValidObjectId(payload.sid) || !(await isSessionActive(payload.sid))) {
    throw new AppError('This session has been signed out. Please sign in again.', 401);
  }

  const user = await User.findById(payload.sub);
  if (!user) throw new AppError('User no longer exists', 401);
  if (!user.isActive) throw new AppError('Your account has been deactivated', 403);

  req.user = user;
  req.sessionId = payload.sid;

  const allowedWhilePending = ['/api/auth/me', '/api/auth/password'];
  if (user.mustChangePassword && !allowedWhilePending.includes(req.originalUrl.split('?')[0])) {
    throw new AppError('You must change your temporary password before continuing.', 403, [
      { field: 'password', message: 'PASSWORD_CHANGE_REQUIRED' },
    ]);
  }
  next();
});

const authorize =
  (...roles) =>
  (req, res, next) => {
    if (!req.user) return next(new AppError('Authentication required', 401));
    if (!roles.includes(req.user.role)) {
      return next(new AppError(`Role "${req.user.role}" is not allowed to perform this action`, 403));
    }
    return next();
  };

module.exports = { protect, authorize };
