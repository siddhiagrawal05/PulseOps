const express = require('express');
const assistant = require('../controllers/assistantController');
const { protect } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const rateLimit = require('../middleware/rateLimit');

const router = express.Router();

router.use(protect);

router.get('/examples', assistant.examples);

router.post(
  '/ask',
  rateLimit({
    windowMs: 60000,
    max: 20,
    keyGenerator: (req) => `assistant:${req.user._id}`,
    message: 'Slow down: 20 questions per minute.',
  }),
  validate({ body: { question: { required: true, type: 'string', min: 2, max: 500 }, history: { type: 'array' } } }),
  assistant.ask
);

router.get('/activity', assistant.activity);

module.exports = router;
