const mongoose = require('mongoose');

const RETENTION_SECONDS = 7 * 24 * 60 * 60;

const checkResultSchema = new mongoose.Schema({
  component: { type: mongoose.Schema.Types.ObjectId, ref: 'Component', required: true },
  service: { type: mongoose.Schema.Types.ObjectId, ref: 'Service', required: true },
  ok: { type: Boolean, required: true },
  statusCode: Number,
  responseTimeMs: Number,
  error: String,
  checkedAt: { type: Date, default: Date.now },
});

checkResultSchema.index({ checkedAt: 1 }, { expireAfterSeconds: RETENTION_SECONDS });
checkResultSchema.index({ component: 1, checkedAt: -1 });
checkResultSchema.index({ service: 1, checkedAt: -1 });

module.exports = mongoose.model('CheckResult', checkResultSchema);
