const express = require('express');
const analytics = require('../controllers/analyticsController');
const { protect } = require('../middleware/auth');
const { validateObjectId } = require('../middleware/validate');

const router = express.Router();

router.use(protect);

router.get('/overview', analytics.overview);
router.get('/uptime', analytics.uptimeAll);
router.get('/slo', analytics.slo);
router.get('/services/:id/latency', validateObjectId('id'), analytics.latency);
router.get('/services/:id/uptime', validateObjectId('id'), analytics.serviceUptime);
router.get('/teams/:id/performance', validateObjectId('id'), analytics.teamPerformance);

module.exports = router;
