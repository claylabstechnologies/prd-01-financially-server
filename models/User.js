const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    password: { type: String, required: true, minlength: 6 },
    role: {
      type: String,
      enum: ['root_admin', 'temp_admin', 'business_admin'],
      default: 'business_admin',
    },
    companyName: { type: String, default: '' },
    plan: { type: String, default: 'Pro Agency' },
    planId: { type: mongoose.Schema.Types.ObjectId, ref: 'Plan', default: null },
    billingCycle: {
      type: String,
      enum: ['monthly', 'yearly', 'one_time', 'none'],
      default: 'none',
    },
    subscriptionEndsAt: { type: Date, default: null },
    mustChangePassword: { type: Boolean, default: false },
    unlockedTemplates: {
      type: [String],
      default: ['classic-blue'],
    },
    isActive: { type: Boolean, default: true },
    expiresAt: { type: Date, default: null }, // For temp_admin
    otpCode: { type: String, default: null },
    otpExpiresAt: { type: Date, default: null },
    pendingNewEmail: { type: String, default: null },
  },
  { timestamps: true }
);

userSchema.pre('save', async function () {
  if (!this.isModified('password')) return;
  const salt = await bcrypt.genSalt(10);
  this.password = await bcrypt.hash(this.password, salt);
});

userSchema.methods.matchPassword = async function (enteredPassword) {
  return await bcrypt.compare(enteredPassword, this.password);
};

module.exports = mongoose.model('User', userSchema);