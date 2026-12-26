const mongoose = require('mongoose');

const paymentProofSchema = new mongoose.Schema(
  {
    amount: { type: Number, required: true, min: 1 },
    utrNumber: { type: String, required: true, trim: true },
    paymentMode: {
      type: String,
      enum: ['UPI', 'NEFT/IMPS', 'Bank Transfer', 'Other'],
      default: 'UPI',
    },
    screenshot: { type: String, required: true }, // Base64 image data URL
    note: { type: String, default: '', trim: true },
    status: {
      type: String,
      enum: ['pending', 'verified', 'rejected'],
      default: 'pending',
    },
    rejectionReason: { type: String, default: '' },
    submittedAt: { type: Date, default: Date.now },
    verifiedAt: { type: Date, default: null },
  },
  { _id: true }
);

const portalLinkSchema = new mongoose.Schema(
  {
    token: { type: String, required: true, unique: true, index: true },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    docType: {
      type: String,
      enum: ['quotation', 'invoice'],
      required: true,
    },
    quotationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Quotation',
      default: null,
    },
    invoiceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Invoice',
      default: null,
    },
    clientName: { type: String, required: true, trim: true },
    clientEmail: { type: String, default: '', lowercase: true, trim: true },
    companySnapshot: {
      companyName: { type: String, default: 'Financialy Agency' },
      email: { type: String, default: '' },
      phone: { type: String, default: '' },
      address: { type: String, default: '' },
      gstin: { type: String, default: '' },
      upiId: { type: String, default: '' },
      logo: { type: String, default: '' },
    },
    status: {
      type: String,
      enum: ['active', 'approved', 'revision_requested', 'revoked'],
      default: 'active',
    },
    approvedByName: { type: String, default: '' },
    approvalNote: { type: String, default: '' },
    approvedAt: { type: Date, default: null },
    revisionNote: { type: String, default: '' },
    revisionRequestedAt: { type: Date, default: null },
    paymentProofs: { type: [paymentProofSchema], default: [] },
    viewCount: { type: Number, default: 0 },
    lastViewedAt: { type: Date, default: null },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

module.exports = mongoose.model('PortalLink', portalLinkSchema);