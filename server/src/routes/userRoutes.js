const express = require('express');
const users = require('../controllers/userController');
const { protect, authorize } = require('../middleware/auth');
const { validate, validateObjectId } = require('../middleware/validate');
const { User } = require('../models');

const router = express.Router();

router.use(protect);

router.get('/', authorize('admin', 'lead'), users.listUsers);

router.post(
  '/',
  authorize('admin'),
  validate({
    body: {
      name: { required: true, type: 'string', min: 2, max: 60 },
      email: { required: true, type: 'string', pattern: /^\S+@\S+\.\S+$/, message: 'email is invalid' },
      password: { required: true, type: 'string', min: 8, max: 100 },
      role: { required: true, enum: User.ROLES },
      team: { objectId: true },
    },
  }),
  users.createUser
);

router.get('/:id', authorize('admin', 'lead'), validateObjectId('id'), users.getUser);

router.put(
  '/:id',
  authorize('admin'),
  validateObjectId('id'),
  validate({
    body: {
      name: { type: 'string', min: 2, max: 60 },
      role: { enum: User.ROLES },
      team: { objectId: true },
      isActive: { type: 'boolean' },
      password: { type: 'string', min: 8, max: 100 },
      resetTwoFactor: { type: 'boolean' },
      unlock: { type: 'boolean' },
    },
  }),
  users.updateUser
);

router.delete('/:id', authorize('admin'), validateObjectId('id'), users.deleteUser);

module.exports = router;
