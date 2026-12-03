const crypto = require('crypto');
const config = require('../config/env');
const fileLogger = require('../utils/fileLogger');

const requestId = (req, res, next) => {
  req.id = crypto.randomUUID();
  res.setHeader('X-Request-Id', req.id);
  next();
};

const requestLogger = (req, res, next) => {
  const started = process.hrtime.bigint();
  res.on('finish', () => {
    const ms = Number(process.hrtime.bigint() - started) / 1e6;
    const who = req.user ? `${req.user.email}(${req.user.role})` : req.service ? `service:${req.service.slug}` : 'anonymous';
    const line = `${req.method} ${req.originalUrl} ${res.statusCode} ${ms.toFixed(1)}ms ${who} id=${req.id}`;
    fileLogger.write('access.log', line);
    if (config.env === 'development') console.log(line);
  });
  next();
};

module.exports = { requestId, requestLogger };
