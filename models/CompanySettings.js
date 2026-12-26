const mongoose = require('mongoose');

const companySettingsSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
  companyName: { type: String, default: 'Financialy Agency' },
  logo: { type: String, default: '' },
  address: { type: String, default: '' },
  email: { type: String, default: '' },
  phone: { type: String, default: '' },
  gstin: { type: String, default: '' },
  defaultGstRate: { type: Number, default: 18 },
  upiId: { type: String, default: '' },
  rateCard: {
    ui_ux: { type: Number, default: 8000 },
    auth: { type: Number, default: 5000 },
    ecommerce: { type: Number, default: 15000 },
    payment: { type: Number, default: 7000 },
    admin: { type: Number, default: 12000 },
    backend: { type: Number, default: 10000 },
    mobile: { type: Number, default: 20000 },
    booking: { type: Number, default: 10000 },
    messaging: { type: Number, default: 6000 },
    ai: { type: Number, default: 14000 },
    seo: { type: Number, default: 4500 },
    qa_deploy: { type: Number, default: 4000 },
  },
  techStackPreferences: {
    webFrontend: { type: String, default: 'React.js' },
    seoFrontend: { type: String, default: 'Next.js' },
    styling: { type: String, default: 'Tailwind CSS' },
    backend: { type: String, default: 'Node.js & Express' },
    database: { type: String, default: 'MongoDB' },
    sqlDatabase: { type: String, default: 'PostgreSQL' },
    mobile: { type: String, default: 'React Native / Flutter' },
    aiAutomation: { type: String, default: 'Python' },
  },
}, { timestamps: true });

module.exports = mongoose.model('CompanySettings', companySettingsSchema);