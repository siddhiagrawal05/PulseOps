const express = require('express');
const policies = require('../controllers/policyController');
const { protect, authorize } = require('../middleware/auth');
const { validate, validateObjectId } = require('../middleware/validate');

const router = express.Router();

router.use(protect);

router.get('/:teamId', authorize('admin', 'lead'), validateObjectId('teamId'), policies.getPolicy);

router.put(
  '/:teamId',
  authorize('admin'),
  validateObjectId('teamId'),
  validate({ body: { levels: { required: true, type: 'array' } } }),
  policies.updatePolicy
);

module.exports = router;
