const { Service } = require('../models');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const { hashApiKey } = require('../utils/apiKeys');

const requireApiKey = asyncHandler(async (req, res, next) => {
  const key = req.headers['x-api-key'];
  if (!key || typeof key !== 'string') {
    throw new AppError('Missing API key. Send it in the x-api-key header.', 401);
  }
  const service = await Service.findOne({ apiKeyHash: hashApiKey(key) });
  if (!service) throw new AppError('Invalid API key', 401);
  req.service = service;
  next();
});

module.exports = requireApiKey;
