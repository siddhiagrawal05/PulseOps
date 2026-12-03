const mongoose = require('mongoose');

const TARGETS = ['on_call', 'team_lead', 'admin'];

const levelSchema = new mongoose.Schema(
  {
    target: { type: String, enum: { values: TARGETS, message: 'Target must be on_call, team_lead or admin' }, required: true },
    waitSeconds: { type: Number, required: true, min: [10, 'Wait time must be at least 10 seconds'], max: 86400 },
  },
  { _id: false }
);

const escalationPolicySchema = new mongoose.Schema(
  {
    team: { type: mongoose.Schema.Types.ObjectId, ref: 'Team', required: true, unique: true },
    levels: {
      type: [levelSchema],
      validate: {
        validator: (levels) => levels.length >= 1 && levels.length <= 5,
        message: 'An escalation policy needs between 1 and 5 levels',
      },
    },
  },
  { timestamps: true }
);

escalationPolicySchema.statics.TARGETS = TARGETS;
escalationPolicySchema.statics.DEFAULT_LEVELS = [
  { target: 'on_call', waitSeconds: 300 },
  { target: 'team_lead', waitSeconds: 600 },
  { target: 'admin', waitSeconds: 600 },
];

module.exports = mongoose.model('EscalationPolicy', escalationPolicySchema);
