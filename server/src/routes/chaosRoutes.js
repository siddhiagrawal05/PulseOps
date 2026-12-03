const express = require('express');
const chaos = require('../controllers/chaosController');
const { protect, authorize } = require('../middleware/auth');
const { validate } = require('../middleware/validate');

const router = express.Router();

router.use(protect, authorize('admin', 'lead'));

router.get('/', chaos.getChaos);
router.get('/history', chaos.chaosHistory);
router.post(
  '/run',
  validate({
    body: {
      scenario: { required: true, type: 'string', max: 30 },
      service: { type: 'string', max: 30 },
      component: { type: 'string', max: 30 },
      state: { type: 'string', max: 30 },
    },
  }),
  chaos.runScenario
);

module.exports = router;
