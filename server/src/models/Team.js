const mongoose = require('mongoose');

const teamSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Team name is required'],
      unique: true,
      trim: true,
      minlength: 2,
      maxlength: 50,
    },
    description: { type: String, trim: true, maxlength: 300, default: '' },
    lead: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    onCallRotation: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    onCallIndex: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true }
);

teamSchema.methods.currentOnCallId = function currentOnCallId() {
  if (!this.onCallRotation.length) return null;
  const entry = this.onCallRotation[this.onCallIndex % this.onCallRotation.length];
  return entry && entry._id ? entry._id : entry;
};

teamSchema.set('toJSON', {
  transform: (doc, ret) => {
    delete ret.__v;
    return ret;
  },
});

module.exports = mongoose.model('Team', teamSchema);
