const mongoose = require('mongoose');

const auditLogSchema = new mongoose.Schema(
  {
    action: { type: String, required: true },
    actorName: { type: String, required: true },
    actorEmail: { type: String, required: true },
    target: { type: String, default: 'System' },
    details: { type: String, default: '' },
    severity: {
      type: String,
      enum: ['info', 'warning', 'danger'],
      default: 'info',
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('AuditLog', auditLogSchema);