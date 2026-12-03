const express = require('express');
const integrations = require('../controllers/integrationController');
const requireApiKey = require('../middleware/apiKey');
const { validate } = require('../middleware/validate');
const rateLimit = require('../middleware/rateLimit');
const { Incident } = require('../models');

const router = express.Router();

router.post(
  '/alerts',
  rateLimit({ windowMs: 60000, max: 60, keyGenerator: (req) => `${req.ip}:${req.headers['x-api-key'] || 'none'}` }),
  requireApiKey,
  validate({
    body: {
      title: { required: true, type: 'string', min: 5, max: 140 },
      message: { type: 'string', max: 2000 },
      severity: { enum: Incident.SEVERITIES },
      component: { type: 'string', max: 50 },
      externalRef: { type: 'string', max: 100 },
    },
  }),
  integrations.receiveAlert
);

module.exports = router;
