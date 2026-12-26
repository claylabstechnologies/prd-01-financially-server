const mongoose = require('mongoose');

const systemConfigSchema = new mongoose.Schema(
  {
    maintenanceMode: { type: Boolean, default: false },
    allowNewRegistrations: { type: Boolean, default: true },
    enableAutoQuoteEngine: { type: Boolean, default: true },
    enableEmailReminders: { type: Boolean, default: true },
    broadcastBanner: {
      enabled: { type: Boolean, default: false },
      message: { type: String, default: '' },
      type: { type: String, enum: ['info', 'warning', 'danger'], default: 'info' },
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('SystemConfig', systemConfigSchema);