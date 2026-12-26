const mongoose = require('mongoose');

const lineItemSchema = new mongoose.Schema({
  title: { type: String, required: true },
  description: { type: String, default: '' },
  price: { type: Number, required: true },
});

const milestoneSchema = new mongoose.Schema({
  stage: { type: String, required: true },
  percentage: { type: Number, required: true },
  amount: { type: Number, required: true },
});

const quotationSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  clientName: { type: String, required: true },
  selectedTier: { type: String, default: 'Standard' },
  projectScope: { type: String, default: '' },
  items: [lineItemSchema],
  subtotal: { type: Number, required: true },
  gstRate: { type: Number, default: 18 },
  gstAmount: { type: Number, default: 0 },
  totalAmount: { type: Number, required: true },
  timeline: { type: String, required: true },
  techStack: [{ type: String }],
  milestones: [milestoneSchema],
  terms: [{ type: String }],
  status: { type: String, default: 'Draft' },
}, { timestamps: true });

module.exports = mongoose.model('Quotation', quotationSchema);