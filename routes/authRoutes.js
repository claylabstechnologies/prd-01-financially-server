const express = require('express');
const router = express.Router();
const {
  registerUser,
  loginUser,
  getMe,
  sendPasswordResetOtp,
  resetPasswordWithOtp,
  updateOwnPassword,
  requestEmailChangeOtp,
  verifyEmailChangeOtp,
} = require('../controllers/authController');
const { protect } = require('../middleware/authMiddleware');

router.post('/register', registerUser);
router.post('/login', loginUser);
router.post('/send-otp', sendPasswordResetOtp);
router.post('/reset-password-otp', resetPasswordWithOtp);

router.get('/me', protect, getMe);
router.put('/update-password', protect, updateOwnPassword);
router.post('/request-email-change', protect, requestEmailChangeOtp);
router.post('/verify-email-change', protect, verifyEmailChangeOtp);

module.exports = router;