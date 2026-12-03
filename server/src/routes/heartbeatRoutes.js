const express = require('express');
const { ping } = require('../controllers/heartbeatController');
const rateLimit = require('../middleware/rateLimit');
const { validate } = require('../middleware/validate');

const router = express.Router();

const limiter = rateLimit({ windowMs: 60000, max: 120, keyGenerator: (req) => `${req.ip}:${req.params.token}` });
const rules = validate({ body: { status: { enum: ['ok', 'fail'] }, message: { type: 'string', max: 200 } } });

router.route('/:token').get(limiter, ping).post(limiter, rules, ping);

module.exports = router;
