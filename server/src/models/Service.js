const mongoose = require('mongoose');

const SERVICE_STATUSES = ['operational', 'degraded', 'partial_outage', 'major_outage'];

const slugify = (value) =>
  value
    .toString()
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

const serviceSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Service name is required'],
      unique: true,
      trim: true,
      minlength: 2,
      maxlength: 60,
    },
    slug: { type: String, unique: true, lowercase: true, trim: true },
    description: { type: String, trim: true, maxlength: 300, default: '' },
    team: { type: mongoose.Schema.Types.ObjectId, ref: 'Team', required: [true, 'Owning team is required'] },
    isPublic: { type: Boolean, default: true },
    status: { type: String, enum: SERVICE_STATUSES, default: 'operational' },
    apiKeyHash: { type: String, select: false, default: null },
    apiKeyPrefix: { type: String, default: null },
    autoHeal: {
      enabled: { type: Boolean, default: false },
      healUrl: {
        type: String,
        trim: true,
        default: '',
        validate: {
          validator: (v) => !v || /^https?:\/\//.test(v),
          message: 'Heal URL must start with http:// or https://',
        },
      },
      maxAttempts: { type: Number, default: 2, min: 1, max: 5 },
      waitSeconds: { type: Number, default: 20, min: 5, max: 300 },
    },
    reportThreshold: { type: Number, default: 5, min: [2, 'Report threshold must be at least 2'] },
    reportWindowMinutes: { type: Number, default: 5, min: 1, max: 60 },
    sloTarget: {
      type: Number,
      default: 99.9,
      min: [90, 'SLO target must be at least 90%'],
      max: [99.999, 'SLO target cannot be above 99.999%'],
    },
  },
  { timestamps: true }
);

serviceSchema.pre('validate', function setSlug() {
  if (this.isModified('name') || !this.slug) this.slug = slugify(this.name || '');
});

serviceSchema.pre('validate', function requireHealUrl() {
  if (this.autoHeal && this.autoHeal.enabled && !this.autoHeal.healUrl) {
    this.invalidate('autoHeal.healUrl', 'Heal URL is required when auto-heal is enabled');
  }
});

serviceSchema.set('toJSON', {
  transform: (doc, ret) => {
    delete ret.apiKeyHash;
    delete ret.__v;
    return ret;
  },
});

serviceSchema.statics.STATUSES = SERVICE_STATUSES;

module.exports = mongoose.model('Service', serviceSchema);
