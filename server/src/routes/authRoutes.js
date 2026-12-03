const express = require('express');
const auth = require('../controllers/authController');
const { protect } = require('../middleware/auth');
const { validate, validateObjectId } = require('../middleware/validate');
const rateLimit = require('../middleware/rateLimit');

const router = express.Router();

const EMAIL = { type: 'string', pattern: /^\S+@\S+\.\S+$/, message: 'email is invalid' };
const CODE = { required: true, type: 'string', min: 6, max: 20 };

const loginLimiter = rateLimit({
  windowMs: 60000,
  max: 10,
  keyGenerator: (req) => `${req.ip}:${String((req.body && req.body.email) || '').toLowerCase()}`,
  message: 'Too many login attempts. Try again in a minute.',
});
const codeLimiter = rateLimit({ windowMs: 60000, max: 10, message: 'Too many codes entered. Try again in a minute.' });

router.get('/config', auth.authConfig);

router.post(
  '/register',
  rateLimit({ windowMs: 60000, max: 5 }),
  validate({
    body: {
      name: { required: true, type: 'string', min: 2, max: 60 },
      email: { ...EMAIL, required: true },
      password: { required: true, type: 'string', min: 8, max: 100 },
    },
  }),
  auth.register
);

router.post(
  '/login',
  loginLimiter,
  validate({ body: { email: { ...EMAIL, required: true }, password: { required: true, type: 'string' } } }),
  auth.login
);

router.post(
  '/2fa/verify',
  codeLimiter,
  validate({ body: { challengeToken: { required: true, type: 'string' }, code: CODE } }),
  auth.verifyTwoFactor
);

router.post('/refresh', auth.refresh);
router.post('/logout', auth.logout);

router.use(protect);

router.get('/me', auth.me);
router.get('/sessions', auth.listSessions);
router.delete('/sessions', auth.revokeOtherSessions);
router.delete('/sessions/:id', validateObjectId('id'), auth.revokeSessionById);

router.put(
  '/password',
  validate({
    body: {
      currentPassword: { required: true, type: 'string' },
      newPassword: { required: true, type: 'string', min: 8, max: 100 },
    },
  }),
  auth.changePassword
);

router.post('/2fa/setup', auth.setupTwoFactor);
router.post('/2fa/enable', codeLimiter, validate({ body: { code: CODE } }), auth.enableTwoFactor);
router.post(
  '/2fa/disable',
  codeLimiter,
  validate({ body: { password: { required: true, type: 'string' }, code: CODE } }),
  auth.disableTwoFactor
);
router.post('/2fa/recovery-codes', codeLimiter, validate({ body: { code: CODE } }), auth.regenerateRecoveryCodes);

module.exports = router;
