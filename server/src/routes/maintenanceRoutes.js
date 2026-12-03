const express = require('express');
const maintenance = require('../controllers/maintenanceController');
const { protect, authorize } = require('../middleware/auth');
const { validate, validateObjectId } = require('../middleware/validate');

const router = express.Router();

const DATE = { type: 'string', pattern: /^\d{4}-\d{2}-\d{2}T/, message: 'must be an ISO date like 2026-12-01T02:00:00Z' };

router.use(protect);

router.get('/', maintenance.listMaintenance);

router.post(
  '/',
  authorize('admin', 'lead'),
  validate({
    body: {
      serviceId: { required: true, objectId: true },
      title: { required: true, type: 'string', min: 5, max: 140 },
      description: { type: 'string', max: 1000 },
      startsAt: { ...DATE, required: true },
      endsAt: { ...DATE, required: true },
      componentIds: { type: 'array', items: 'objectId' },
    },
  }),
  maintenance.createMaintenance
);

router.put(
  '/:id',
  authorize('admin', 'lead'),
  validateObjectId('id'),
  validate({
    body: {
      title: { type: 'string', min: 5, max: 140 },
      description: { type: 'string', max: 1000 },
      startsAt: DATE,
      endsAt: DATE,
      componentIds: { type: 'array', items: 'objectId' },
    },
  }),
  maintenance.updateMaintenance
);

router.delete('/:id', authorize('admin', 'lead'), validateObjectId('id'), maintenance.endMaintenance);

module.exports = router;
