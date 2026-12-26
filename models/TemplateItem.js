const mongoose = require('mongoose');

const templateItemSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
    category: {
      type: String,
      enum: ['quotation', 'invoice', 'both'],
      default: 'both',
    },
    description: { type: String, default: '' },
    price: { type: Number, default: 0 }, // 0 = Free default template
    accentColor: { type: String, default: '#2563eb' },
    layoutStyle: {
      type: String,
      enum: ['classic', 'modern', 'minimal', 'executive'],
      default: 'modern',
    },
    canvasMode: { type: Boolean, default: false },
    canvasBg: { type: String, default: '#ffffff' },
    elements: { type: [mongoose.Schema.Types.Mixed], default: [] },
    designConfig: { type: mongoose.Schema.Types.Mixed, default: {} },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

module.exports = mongoose.model('TemplateItem', templateItemSchema);