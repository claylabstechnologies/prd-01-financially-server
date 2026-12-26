const express = require('express');
const router = express.Router();
const {
  generatePortalLink,
  getMyPortalLinks,
  sendPortalLinkEmail,
  verifyPaymentProof,
  togglePortalLink,
  getPublicPortalData,
  approveQuotationPublic,
  requestQuotationChanges,
  submitPaymentProof,
} = require('../controllers/portalController');
const { protect } = require('../middleware/authMiddleware');

// Public Client Portal Routes (token-gated, no login required)
router.get('/public/:token', getPublicPortalData);
router.post('/public/:token/approve', approveQuotationPublic);
router.post('/public/:token/request-changes', requestQuotationChanges);
router.post('/public/:token/submit-proof', submitPaymentProof);

// Protected Business Admin Routes
router.post('/generate', protect, generatePortalLink);
router.get('/links', protect, getMyPortalLinks);
router.post('/links/:linkId/send-email', protect, sendPortalLinkEmail);
router.post('/links/:linkId/proofs/:proofId/verify', protect, verifyPaymentProof);
router.post('/links/:linkId/toggle', protect, togglePortalLink);

module.exports = router;