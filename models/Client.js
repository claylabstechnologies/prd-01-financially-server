const mongoose = require('mongoose');

const clientSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  name: {
    type: String,
    required: [true, 'Client name is required']
  },
  email: {
    type: String,
    required: [true, 'Email is required']
  },
  requirement: {
    type: String,
    required: [true, 'Project requirement is required']
  },
  minAmount: {
    type: Number,
    required: [true, 'Minimum amount is required']
  }
}, { timestamps: true }); // timestamps auto-ah createdAt & updatedAt add pannidum

module.exports = mongoose.model('Client', clientSchema);