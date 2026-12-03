const mongoose = require('mongoose');

const STATUSES = ['auto_healing', 'triggered', 'acknowledged', 'investigating', 'resolved'];
const SEVERITIES = ['SEV1', 'SEV2', 'SEV3'];
const SOURCES = ['monitor', 'api', 'user_reports', 'manual'];
const OPEN_STATUSES = STATUSES.filter((s) => s !== 'resolved');

const incidentSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, unique: true },
    title: {
      type: String,
      required: [true, 'Title is required'],
      trim: true,
      minlength: [5, 'Title must be at least 5 characters'],
      maxlength: [140, 'Title cannot exceed 140 characters'],
    },
    description: { type: String, trim: true, maxlength: 2000, default: '' },
    service: { type: mongoose.Schema.Types.ObjectId, ref: 'Service', required: true },
    components: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Component' }],
    team: { type: mongoose.Schema.Types.ObjectId, ref: 'Team', required: true },
    severity: { type: String, enum: { values: SEVERITIES, message: 'Severity must be SEV1, SEV2 or SEV3' }, default: 'SEV2' },
    status: { type: String, enum: STATUSES, default: 'triggered' },
    source: { type: String, enum: SOURCES, required: true },
    assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    escalationLevel: { type: Number, default: 0, min: 0 },
    nextEscalationAt: { type: Date, default: null },
    triggeredAt: { type: Date, default: Date.now },
    acknowledgedAt: Date,
    acknowledgedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    resolvedAt: Date,
    resolvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    resolution: { type: String, enum: ['manual', 'auto_healed', null], default: null },
    resolutionNote: { type: String, trim: true, maxlength: 1000, default: '' },
    autoHeal: {
      attempts: { type: Number, default: 0 },
      startedAt: Date,
      lastAttemptAt: Date,
    },
    publicMessage: {
      text: { type: String, trim: true, maxlength: 500, default: '' },
      updatedAt: Date,
    },
    postmortem: {
      summary: String,
      impact: String,
      rootCause: String,
      timeline: [String],
      actionItems: [String],
      generatedBy: String,
      generatedAt: Date,
    },
    externalRef: { type: String, trim: true, default: null },
  },
  { timestamps: true }
);

incidentSchema.index({ status: 1, severity: 1, triggeredAt: -1 });
incidentSchema.index({ service: 1, status: 1 });
incidentSchema.index({ status: 1, nextEscalationAt: 1 });
incidentSchema.index({ team: 1, triggeredAt: -1 });
incidentSchema.index({ title: 'text', description: 'text' });

incidentSchema.virtual('isOpen').get(function isOpen() {
  if (!this.status) return null;
  return this.status !== 'resolved';
});

incidentSchema.virtual('durationMs').get(function durationMs() {
  if (!this.triggeredAt) return null;
  const end = this.resolvedAt ? this.resolvedAt.getTime() : Date.now();
  return end - this.triggeredAt.getTime();
});

incidentSchema.set('toJSON', {
  virtuals: true,
  transform: (doc, ret) => {
    delete ret.__v;
    delete ret.id;
    return ret;
  },
});

incidentSchema.statics.STATUSES = STATUSES;
incidentSchema.statics.SEVERITIES = SEVERITIES;
incidentSchema.statics.SOURCES = SOURCES;
incidentSchema.statics.OPEN_STATUSES = OPEN_STATUSES;

module.exports = mongoose.model('Incident', incidentSchema);
