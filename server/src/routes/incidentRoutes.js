const express = require('express');
const incidents = require('../controllers/incidentController');
const { protect, authorize } = require('../middleware/auth');
const { validate, validateObjectId } = require('../middleware/validate');
const { Incident } = require('../models');

const router = express.Router();
const responders = ['admin', 'lead', 'engineer'];
const managers = ['admin', 'lead'];

router.use(protect);

router.get('/', incidents.listIncidents);

router.post(
  '/',
  authorize(...managers),
  validate({
    body: {
      serviceId: { required: true, objectId: true },
      title: { required: true, type: 'string', min: 5, max: 140 },
      description: { type: 'string', max: 2000 },
      severity: { enum: Incident.SEVERITIES },
      componentIds: { type: 'array', items: 'objectId' },
    },
  }),
  incidents.createIncident
);

router.use('/:id', validateObjectId('id'));

router.get('/:id', incidents.getIncident);
router.get('/:id/timeline', incidents.getTimeline);
router.get('/:id/summary', incidents.getSummary);
router.get('/:id/similar', incidents.getSimilar);
router.post('/:id/suggestions', authorize(...responders), incidents.getSuggestions);

router.put('/:id/acknowledge', authorize(...responders), incidents.acknowledge);

router.put(
  '/:id/status',
  authorize(...responders),
  validate({ body: { status: { required: true, enum: ['investigating'] } } }),
  incidents.updateStatus
);

router.put('/:id/resolve', authorize(...responders), validate({ body: { note: { type: 'string', max: 1000 } } }), incidents.resolve);

router.put('/:id/assign', authorize(...managers), validate({ body: { userId: { required: true, objectId: true } } }), incidents.assign);

router.put(
  '/:id/severity',
  authorize(...managers),
  validate({ body: { severity: { required: true, enum: Incident.SEVERITIES } } }),
  incidents.setSeverity
);

router.put(
  '/:id/public-message',
  authorize(...managers),
  validate({ body: { text: { required: true, type: 'string', min: 5, max: 500 } } }),
  incidents.setPublicMessage
);

router.get('/:id/messages', incidents.listMessages);

router.post(
  '/:id/messages',
  authorize(...responders),
  validate({ body: { text: { required: true, type: 'string', min: 1, max: 1000 } } }),
  incidents.postMessage
);

router.post('/:id/postmortem', authorize(...managers), incidents.generatePostmortem);

module.exports = router;
