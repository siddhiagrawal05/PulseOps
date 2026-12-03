const express = require('express');
const services = require('../controllers/serviceController');
const { protect, authorize } = require('../middleware/auth');
const { validate, validateObjectId } = require('../middleware/validate');

const router = express.Router();

const componentRules = {
  name: { type: 'string', min: 2, max: 50 },
  type: { enum: ['http', 'keyword', 'tcp', 'ssl', 'heartbeat'] },
  checkUrl: { type: 'string', pattern: /^(https?|tcp):\/\/\S+$/, message: 'checkUrl must start with http://, https:// or tcp://' },
  keyword: { type: 'string', max: 100 },
  sslWarningDays: { type: 'number', min: 1, max: 90 },
  graceSeconds: { type: 'number', min: 0, max: 3600 },
  method: { enum: ['GET', 'HEAD'] },
  expectedStatus: { type: 'number', min: 100, max: 599 },
  intervalSeconds: { type: 'number', min: 5, max: 3600 },
  timeoutMs: { type: 'number', min: 500, max: 30000 },
  degradedThresholdMs: { type: 'number', min: 100 },
  failureThreshold: { type: 'number', min: 1, max: 10 },
  isPaused: { type: 'boolean' },
};

const serviceRules = {
  name: { type: 'string', min: 2, max: 60 },
  description: { type: 'string', max: 300 },
  team: { objectId: true },
  isPublic: { type: 'boolean' },
  autoHeal: { type: 'object' },
  reportThreshold: { type: 'number', min: 2 },
  reportWindowMinutes: { type: 'number', min: 1, max: 60 },
  sloTarget: { type: 'number', min: 90, max: 99.999 },
};

router.use(protect);

router.get('/', services.listServices);

router.post(
  '/',
  authorize('admin'),
  validate({
    body: {
      ...serviceRules,
      name: { ...serviceRules.name, required: true },
      team: { ...serviceRules.team, required: true },
      components: { type: 'array' },
    },
  }),
  services.createService
);

router.get('/:id', validateObjectId('id'), services.getService);
router.put('/:id', authorize('admin'), validateObjectId('id'), validate({ body: serviceRules }), services.updateService);
router.delete('/:id', authorize('admin'), validateObjectId('id'), services.deleteService);

router.post(
  '/:id/components',
  authorize('admin'),
  validateObjectId('id'),
  validate({
    body: {
      ...componentRules,
      name: { ...componentRules.name, required: true },
    },
  }),
  services.addComponent
);

router.put(
  '/:id/components/:componentId',
  authorize('admin'),
  validateObjectId('id', 'componentId'),
  validate({ body: componentRules }),
  services.updateComponent
);

router.delete('/:id/components/:componentId', authorize('admin'), validateObjectId('id', 'componentId'), services.deleteComponent);

router.post('/:id/api-key', authorize('admin'), validateObjectId('id'), services.rotateApiKey);
router.post('/:id/heal', authorize('admin', 'lead', 'engineer'), validateObjectId('id'), services.heal);
router.post('/:id/check', authorize('admin', 'lead', 'engineer'), validateObjectId('id'), services.checkNow);

module.exports = router;
