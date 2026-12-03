const mongoose = require('mongoose');

const uptimeDailySchema = new mongoose.Schema({
  component: { type: mongoose.Schema.Types.ObjectId, ref: 'Component', required: true },
  service: { type: mongoose.Schema.Types.ObjectId, ref: 'Service', required: true },
  day: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
  checks: { type: Number, default: 0 },
  ok: { type: Number, default: 0 },
  avgResponseMs: Number,
  maxResponseMs: Number,
  updatedAt: { type: Date, default: Date.now },
});

uptimeDailySchema.index({ component: 1, day: 1 }, { unique: true });
uptimeDailySchema.index({ service: 1, day: 1 });

module.exports = mongoose.model('UptimeDaily', uptimeDailySchema);
