const mongoose = require('mongoose');

const invoiceItemSchema = new mongoose.Schema({
  title: { type: String, required: true },
  description: { type: String, default: '' },
  price: { type: Number, required: true },
});

const invoiceSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  quotationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Quotation', default: null },
  invoiceNumber: { type: String, default: () => `INV-${Date.now().toString().slice(-6)}` },
  clientName: { type: String, required: true },
  items: [invoiceItemSchema],
  subtotal: { type: Number, default: 0 },
  gstRate: { type: Number, default: 18 },
  gstAmount: { type: Number, default: 0 },
  totalAmount: { type: Number, required: true },
  paid: { type: Number, default: 0 },
  pending: { type: Number, required: true },
  dueDate: { type: Date, required: true },
  status: { type: String, default: 'Pending' }, // Pending, Partially Paid, Paid
  emailSent: { type: Boolean, default: false },
  notes: { type: String, default: '' },
  paymentHistory: [
    {
      amount: { type: Number, required: true },
      mode: { type: String, default: 'UPI' },
      proofImage: { type: String, required: true }, // Base64 screenshot proof
      note: { type: String, default: '' },
      date: { type: Date, default: Date.now },
    },
  ],
}, { timestamps: true });

module.exports = mongoose.model('Invoice', invoiceSchema);