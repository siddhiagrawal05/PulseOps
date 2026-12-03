const express = require('express');
const publicStatus = require('../controllers/publicController');
const { validate } = require('../middleware/validate');
const rateLimit = require('../middleware/rateLimit');

const router = express.Router();

const reportLimiter = rateLimit({
  windowMs: 60000,
  max: 5,
  keyGenerator: (req) => `${req.ip}:${req.params.slug}`,
  message: 'You have already reported this recently. Thanks, we are on it.',
});

const subscribeLimiter = rateLimit({ windowMs: 60000, max: 5 });

router.get('/status', publicStatus.status);
router.get('/services/:slug', publicStatus.serviceDetail);
router.get('/services/:slug/history', publicStatus.history);

router.post('/services/:slug/reports', reportLimiter, validate({ body: { componentId: { objectId: true } } }), publicStatus.report);

router.post(
  '/services/:slug/subscribe',
  subscribeLimiter,
  validate({ body: { email: { required: true, type: 'string', pattern: /^\S+@\S+\.\S+$/, message: 'email is invalid' } } }),
  publicStatus.subscribe
);

module.exports = router;
