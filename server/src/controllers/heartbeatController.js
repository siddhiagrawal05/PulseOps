const { Component } = require('../models');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const monitor = require('../services/monitor');

const ping = asyncHandler(async (req, res) => {
  const component = await Component.findOne({ heartbeatToken: req.params.token, type: 'heartbeat' });
  if (!component) throw new AppError('Unknown heartbeat token', 404);

  const body = req.body || {};
  const reported = String(body.status || req.query.status || 'ok').toLowerCase();
  const message = String(body.message || req.query.message || '').slice(0, 200);

  component.lastHeartbeatAt = new Date();
  component.lastHeartbeatStatus = reported === 'fail' ? 'fail' : 'ok';
  component.lastHeartbeatMessage = message;
  await component.save();

  const result = component.isPaused ? { status: component.status } : await monitor.checkComponent(component);

  res.json({
    success: true,
    message: reported === 'fail' ? 'Failure reported' : 'Heartbeat received',
    data: {
      component: component.name,
      status: result.status,
      nextHeartbeatDueBy: new Date(Date.now() + (component.intervalSeconds + component.graceSeconds) * 1000),
    },
  });
});

module.exports = { ping };
