const crypto = require('crypto');
const mongoose = require('mongoose');

const COMPONENT_STATUSES = ['operational', 'degraded', 'down'];
const CHECK_TYPES = ['http', 'keyword', 'tcp', 'ssl', 'heartbeat'];

const URL_RULES = {
  http: { pattern: /^https?:\/\/\S+$/, message: 'Health check URL must start with http:// or https://' },
  keyword: { pattern: /^https?:\/\/\S+$/, message: 'Health check URL must start with http:// or https://' },
  tcp: { pattern: /^tcp:\/\/[^\s:/]+:\d{1,5}$/, message: 'TCP checks need an address like tcp://host:port' },
  ssl: { pattern: /^https:\/\/\S+$/, message: 'SSL checks need an https:// URL' },
};

const componentSchema = new mongoose.Schema(
  {
    service: { type: mongoose.Schema.Types.ObjectId, ref: 'Service', required: true },
    name: {
      type: String,
      required: [true, 'Component name is required'],
      trim: true,
      minlength: 2,
      maxlength: 50,
    },
    type: { type: String, enum: { values: CHECK_TYPES, message: 'Check type {VALUE} is not supported' }, default: 'http' },
    checkUrl: { type: String, trim: true, default: '' },
    method: { type: String, enum: ['GET', 'HEAD'], default: 'GET' },
    expectedStatus: { type: Number, default: 200, min: 100, max: 599 },
    keyword: { type: String, trim: true, maxlength: 100, default: '' },
    sslWarningDays: { type: Number, default: 14, min: 1, max: 90 },
    sslExpiresAt: Date,
    sslDaysLeft: Number,
    sslIssuer: String,
    heartbeatToken: { type: String, default: null },
    graceSeconds: { type: Number, default: 30, min: 0, max: 3600 },
    lastHeartbeatAt: Date,
    lastHeartbeatStatus: { type: String, enum: ['ok', 'fail', null], default: null },
    lastHeartbeatMessage: { type: String, default: '' },
    intervalSeconds: { type: Number, default: 30, min: [5, 'Interval must be at least 5 seconds'], max: 3600 },
    timeoutMs: { type: Number, default: 5000, min: 500, max: 30000 },
    degradedThresholdMs: { type: Number, default: 2000, min: 100 },
    failureThreshold: { type: Number, default: 2, min: 1, max: 10 },
    status: { type: String, enum: COMPONENT_STATUSES, default: 'operational' },
    consecutiveFailures: { type: Number, default: 0 },
    alertSuppressed: { type: Boolean, default: false },
    lastCheckedAt: Date,
    lastResponseTimeMs: Number,
    lastStatusCode: Number,
    lastError: String,
    nextCheckAt: { type: Date, default: Date.now },
    isPaused: { type: Boolean, default: false },
  },
  { timestamps: true }
);

componentSchema.index({ service: 1, name: 1 }, { unique: true });
componentSchema.index({ isPaused: 1, nextCheckAt: 1 });
componentSchema.index({ heartbeatToken: 1 }, { unique: true, partialFilterExpression: { heartbeatToken: { $type: 'string' } } });

componentSchema.pre('validate', function checkTypeRules() {
  if (this.type === 'heartbeat') {
    this.checkUrl = '';
    if (!this.heartbeatToken) this.heartbeatToken = `hb_${crypto.randomBytes(12).toString('hex')}`;
    return;
  }
  this.heartbeatToken = null;
  const rule = URL_RULES[this.type];
  if (!this.checkUrl) this.invalidate('checkUrl', 'Health check URL is required');
  else if (!rule.pattern.test(this.checkUrl)) this.invalidate('checkUrl', rule.message);
  if (this.type === 'keyword' && !this.keyword) this.invalidate('keyword', 'Keyword checks need a keyword to look for');
});

componentSchema.set('toJSON', {
  transform: (doc, ret) => {
    delete ret.__v;
    return ret;
  },
});

componentSchema.statics.STATUSES = COMPONENT_STATUSES;
componentSchema.statics.CHECK_TYPES = CHECK_TYPES;

module.exports = mongoose.model('Component', componentSchema);
