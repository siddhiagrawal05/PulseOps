const mongoose = require('mongoose');

const maintenanceSchema = new mongoose.Schema(
  {
    service: { type: mongoose.Schema.Types.ObjectId, ref: 'Service', required: true },
    components: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Component' }],
    title: {
      type: String,
      required: [true, 'Title is required'],
      trim: true,
      minlength: [5, 'Title must be at least 5 characters'],
      maxlength: [140, 'Title cannot exceed 140 characters'],
    },
    description: { type: String, trim: true, maxlength: 1000, default: '' },
    startsAt: { type: Date, required: [true, 'Start time is required'] },
    endsAt: { type: Date, required: [true, 'End time is required'] },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    cancelledAt: { type: Date, default: null },
  },
  { timestamps: true }
);

maintenanceSchema.index({ service: 1, startsAt: 1, endsAt: 1 });
maintenanceSchema.index({ endsAt: -1 });

maintenanceSchema.pre('validate', function checkWindow() {
  if (this.startsAt && this.endsAt) {
    if (this.endsAt <= this.startsAt) this.invalidate('endsAt', 'End time must be after the start time');
    if (this.endsAt - this.startsAt > 7 * 24 * 60 * 60 * 1000)
      this.invalidate('endsAt', 'A maintenance window cannot be longer than 7 days');
  }
});

maintenanceSchema.virtual('status').get(function status() {
  if (this.cancelledAt) return 'cancelled';
  const now = Date.now();
  if (!this.startsAt || !this.endsAt) return 'scheduled';
  if (this.endsAt.getTime() <= now) return 'completed';
  if (this.startsAt.getTime() <= now) return 'in_progress';
  return 'scheduled';
});

maintenanceSchema.statics.findActive = function findActive(serviceId, componentId = null) {
  const now = new Date();
  const filter = { service: serviceId, cancelledAt: null, startsAt: { $lte: now }, endsAt: { $gt: now } };
  if (componentId) filter.$or = [{ components: { $size: 0 } }, { components: componentId }];
  return this.findOne(filter).sort({ startsAt: 1 });
};

maintenanceSchema.set('toJSON', {
  virtuals: true,
  transform: (doc, ret) => {
    delete ret.__v;
    delete ret.id;
    return ret;
  },
});

module.exports = mongoose.model('Maintenance', maintenanceSchema);
