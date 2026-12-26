const mongoose = require('mongoose');

const planSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
    tagline: { type: String, default: '' },
    billingType: {
      type: String,
      enum: ['recurring', 'one_time'],
      default: 'recurring',
    },
    monthlyPrice: { type: Number, default: 0 },
    yearlyPrice: { type: Number, default: 0 },
    oneTimePrice: { type: Number, default: 0 },
    badge: { type: String, default: '' },
    isActive: { type: Boolean, default: true },
    sortOrder: { type: Number, default: 0 },
    features: {
      maxClients: { type: Number, default: 5 }, // -1 = Unlimited
      maxQuotesPerMonth: { type: Number, default: 10 }, // -1 = Unlimited
      enablePythonQuoteEngine: { type: Boolean, default: false },
      enableEmailReminders: { type: Boolean, default: false },
      enableCustomBranding: { type: Boolean, default: true },
      enableUpiQr: { type: Boolean, default: true },
    },
    highlights: [{ type: String }],
  },
  { timestamps: true }
);

module.exports = mongoose.model('Plan', planSchema);