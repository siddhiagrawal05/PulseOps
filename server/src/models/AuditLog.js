const mongoose = require('mongoose');

const auditLogSchema = new mongoose.Schema(
  {
    incident: { type: mongoose.Schema.Types.ObjectId, ref: 'Incident', default: null },
    service: { type: mongoose.Schema.Types.ObjectId, ref: 'Service', default: null },
    action: { type: String, required: true, trim: true },
    actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    actorLabel: { type: String, default: 'system' },
    message: { type: String, required: true, maxlength: 1000 },
    meta: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

auditLogSchema.index({ incident: 1, createdAt: 1 });
auditLogSchema.index({ createdAt: -1 });
auditLogSchema.index({ action: 1, createdAt: -1 });

const IMMUTABLE_ERROR = 'Audit log entries are immutable and cannot be changed or deleted';

['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne', 'findOneAndReplace', 'deleteOne', 'deleteMany', 'findOneAndDelete'].forEach(
  (operation) => {
    auditLogSchema.pre(operation, function blockChange() {
      throw new Error(IMMUTABLE_ERROR);
    });
  }
);

auditLogSchema.pre('save', function onlyInsert() {
  if (!this.isNew) throw new Error(IMMUTABLE_ERROR);
});

auditLogSchema.set('toJSON', {
  transform: (doc, ret) => {
    delete ret.__v;
    return ret;
  },
});

module.exports = mongoose.model('AuditLog', auditLogSchema);
