const jwt = require('jsonwebtoken');
const nodemailer = require('nodemailer');
const User = require('../models/User');

const transporter = nodemailer.createTransport({
  service: 'gmail',
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS,
  },
});

const generateToken = (id, role) => {
  return jwt.sign({ id, role }, process.env.JWT_SECRET, { expiresIn: '7d' });
};

const formatUserResponse = (user) => ({
  _id: user._id,
  name: user.name,
  email: user.email,
  role: user.role,
  companyName: user.companyName,
  plan: user.plan,
  planId: user.planId,
  billingCycle: user.billingCycle,
  subscriptionEndsAt: user.subscriptionEndsAt,
  mustChangePassword: user.mustChangePassword,
  unlockedTemplates: user.unlockedTemplates || ['classic-blue'],
  expiresAt: user.expiresAt,
  token: generateToken(user._id, user.role),
});

// POST /api/auth/register
const registerUser = async (req, res) => {
  try {
    const { name, email, password, companyName } = req.body;
    if (!name || !email || !password) {
      return res.status(400).json({ message: 'Name, email, and password are required' });
    }

    const userExists = await User.findOne({ email });
    if (userExists) {
      return res.status(400).json({ message: 'User already exists with this email' });
    }

    const user = await User.create({
      name,
      email,
      password,
      role: 'business_admin',
      companyName: companyName || '',
    });

    res.status(201).json(formatUserResponse(user));
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// POST /api/auth/login
const loginUser = async (req, res) => {
  try {
    const { email, password } = req.body;
    const user = await User.findOne({ email }).populate('planId');

    if (!user || !(await user.matchPassword(password))) {
      return res.status(401).json({ message: 'Invalid email or password' });
    }

    if (!user.isActive) {
      return res.status(403).json({ message: 'Your account has been deactivated. Contact support.' });
    }

    if (user.role === 'temp_admin' && user.expiresAt && new Date() > new Date(user.expiresAt)) {
      return res.status(403).json({ message: 'Temporary admin credentials have expired.' });
    }

    res.status(200).json(formatUserResponse(user));
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// GET /api/auth/me
const getMe = async (req, res) => {
  const user = await User.findById(req.user._id).select('-password').populate('planId');
  res.status(200).json(user);
};

// POST /api/auth/send-otp — Send 6-digit OTP to registered email for password reset
const sendPasswordResetOtp = async (req, res) => {
  try {
    const { email } = req.body;
    if (!email) return res.status(400).json({ message: 'Email is required' });

    const user = await User.findOne({ email: email.toLowerCase().trim() });
    if (!user) {
      return res.status(404).json({ message: 'No account found with this email address' });
    }

    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    user.otpCode = otp;
    user.otpExpiresAt = new Date(Date.now() + 10 * 60 * 1000); // 10 mins
    await user.save();

    await transporter.sendMail({
      from: process.env.EMAIL_USER,
      to: user.email,
      subject: `Financialy Verification Code: ${otp}`,
      html: `
        <div style="font-family: sans-serif; max-width: 480px; margin: auto; padding: 24px; border: 1px solid #e5e7eb; border-radius: 12px;">
          <h2 style="color: #2563eb; margin-bottom: 8px;">Security Verification Code</h2>
          <p style="color: #4b5563; font-size: 14px;">Hi ${user.name}, use the 6-digit OTP below to reset your Financialy password:</p>
          <div style="margin: 20px 0; padding: 14px; background: #f3f4f6; border-radius: 8px; text-align: center; font-size: 28px; font-weight: bold; letter-spacing: 6px; color: #111827;">
            ${otp}
          </div>
          <p style="color: #6b7280; font-size: 12px;">This code expires in 10 minutes. If you didn't request this, ignore this email.</p>
        </div>
      `,
    });

    res.status(200).json({ message: `6-digit OTP sent to ${user.email}` });
  } catch (error) {
    console.error('Send OTP Error:', error);
    res.status(500).json({ message: 'Failed to send OTP email. Check .env email settings.' });
  }
};

// POST /api/auth/reset-password-otp — Verify OTP and set permanent password
const resetPasswordWithOtp = async (req, res) => {
  try {
    const { email, otp, newPassword } = req.body;
    if (!email || !otp || !newPassword || newPassword.length < 6) {
      return res.status(400).json({ message: 'Email, valid OTP, and password (min 6 chars) are required' });
    }

    const user = await User.findOne({ email: email.toLowerCase().trim() });
    if (!user || !user.otpCode || user.otpCode !== String(otp).trim()) {
      return res.status(400).json({ message: 'Invalid verification OTP' });
    }

    if (!user.otpExpiresAt || new Date() > new Date(user.otpExpiresAt)) {
      return res.status(400).json({ message: 'OTP has expired. Request a new code.' });
    }

    user.password = newPassword;
    user.mustChangePassword = false;
    user.otpCode = null;
    user.otpExpiresAt = null;
    await user.save();

    res.status(200).json({
      message: 'Password updated successfully!',
      ...formatUserResponse(user),
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// PUT /api/auth/update-password — First-login temporary password change
const updateOwnPassword = async (req, res) => {
  try {
    const { newPassword } = req.body;
    if (!newPassword || newPassword.length < 6) {
      return res.status(400).json({ message: 'New password must be at least 6 characters' });
    }

    const user = await User.findById(req.user._id);
    if (!user) return res.status(404).json({ message: 'User not found' });

    user.password = newPassword;
    user.mustChangePassword = false;
    await user.save();

    res.status(200).json({
      message: 'Permanent password set successfully!',
      ...formatUserResponse(user),
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// POST /api/auth/request-email-change — Send OTP to NEW email before updating User ID
const requestEmailChangeOtp = async (req, res) => {
  try {
    const { newEmail } = req.body;
    if (!newEmail) return res.status(400).json({ message: 'New email is required' });

    const normalized = newEmail.toLowerCase().trim();
    const exists = await User.findOne({ email: normalized });
    if (exists) {
      return res.status(400).json({ message: 'This email is already registered to another account' });
    }

    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    const user = await User.findById(req.user._id);
    user.pendingNewEmail = normalized;
    user.otpCode = otp;
    user.otpExpiresAt = new Date(Date.now() + 10 * 60 * 1000);
    await user.save();

    await transporter.sendMail({
      from: process.env.EMAIL_USER,
      to: normalized,
      subject: `Verify Your New Financialy Email: ${otp}`,
      html: `
        <div style="font-family: sans-serif; max-width: 480px; margin: auto; padding: 24px; border: 1px solid #e5e7eb; border-radius: 12px;">
          <h2 style="color: #2563eb;">Confirm Your New Email Address</h2>
          <p style="font-size: 14px; color: #4b5563;">Enter this 6-digit verification code in Financialy Settings to update your login User ID:</p>
          <div style="margin: 20px 0; padding: 14px; background: #f3f4f6; border-radius: 8px; text-align: center; font-size: 28px; font-weight: bold; letter-spacing: 6px;">
            ${otp}
          </div>
          <p style="font-size: 12px; color: #6b7280;">Expires in 10 minutes.</p>
        </div>
      `,
    });

    res.status(200).json({ message: `Verification OTP sent to ${normalized}` });
  } catch (error) {
    res.status(500).json({ message: 'Failed to send verification email.' });
  }
};

// POST /api/auth/verify-email-change — Verify OTP and switch login email ID
const verifyEmailChangeOtp = async (req, res) => {
  try {
    const { otp } = req.body;
    const user = await User.findById(req.user._id);

    if (!user?.pendingNewEmail || user.otpCode !== String(otp).trim()) {
      return res.status(400).json({ message: 'Invalid verification OTP' });
    }
    if (!user.otpExpiresAt || new Date() > new Date(user.otpExpiresAt)) {
      return res.status(400).json({ message: 'OTP expired. Request a new code.' });
    }

    user.email = user.pendingNewEmail;
    user.pendingNewEmail = null;
    user.otpCode = null;
    user.otpExpiresAt = null;
    await user.save();

    res.status(200).json({
      message: `Login email updated to ${user.email}!`,
      ...formatUserResponse(user),
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

module.exports = {
  registerUser,
  loginUser,
  getMe,
  sendPasswordResetOtp,
  resetPasswordWithOtp,
  updateOwnPassword,
  requestEmailChangeOtp,
  verifyEmailChangeOtp,
};