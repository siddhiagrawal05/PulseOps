const express = require('express');
const teams = require('../controllers/teamController');
const { protect, authorize } = require('../middleware/auth');
const { validate, validateObjectId } = require('../middleware/validate');

const router = express.Router();

router.use(protect);

router.get('/', teams.listTeams);

router.post(
  '/',
  authorize('admin'),
  validate({
    body: {
      name: { required: true, type: 'string', min: 2, max: 50 },
      description: { type: 'string', max: 300 },
      lead: { objectId: true },
    },
  }),
  teams.createTeam
);

router.get('/:id', validateObjectId('id'), teams.getTeam);

router.put(
  '/:id',
  authorize('admin'),
  validateObjectId('id'),
  validate({
    body: {
      name: { type: 'string', min: 2, max: 50 },
      description: { type: 'string', max: 300 },
      lead: { objectId: true },
    },
  }),
  teams.updateTeam
);

router.get('/:id/on-call', validateObjectId('id'), teams.getOnCall);

router.put(
  '/:id/on-call',
  authorize('admin', 'lead'),
  validateObjectId('id'),
  validate({
    body: {
      rotation: { type: 'array', items: 'objectId' },
      onCallIndex: { type: 'number', min: 0 },
    },
  }),
  teams.updateOnCall
);

module.exports = router;
