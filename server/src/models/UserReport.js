const mongoose = require('mongoose');

const userReportSchema = new mongoose.Schema({
  service: { type: mongoose.Schema.Types.ObjectId, ref: 'Service', required: true },
  component: { type: mongoose.Schema.Types.ObjectId, ref: 'Component', default: null },
  reporterHash: { type: String, required: true },
  createdAt: { type: Date, default: Date.now },
});

userReportSchema.index({ createdAt: 1 }, { expireAfterSeconds: 24 * 60 * 60 });
userReportSchema.index({ service: 1, createdAt: -1 });

module.exports = mongoose.model('UserReport', userReportSchema);
