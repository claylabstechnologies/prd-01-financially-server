const express = require('express');
const router = express.Router();
const {
  getPublicCatalog,
  createSubscriptionOrder,
  verifySubscriptionPayment,
  createTemplateOrder,
  verifyTemplatePayment,
  handleRazorpayWebhook,
  getAllPlansAdmin,
  createPlan,
  updatePlan,
  deletePlan,
  getAllTemplatesAdmin,
  createTemplateItem,
  updateTemplateItem,
  deleteTemplateItem,
  getAllOrdersAdmin,
} = require('../controllers/subscriptionController');
const { protect, authorize } = require('../middleware/authMiddleware');

// Public SaaS Website & Checkout Routes
router.get('/public', getPublicCatalog);
router.post('/create-order', createSubscriptionOrder);
router.post('/verify-payment', verifySubscriptionPayment);

// Razorpay Server-to-Server Webhook (Public — verified via x-razorpay-signature + req.rawBody)
router.post('/webhook', handleRazorpayWebhook);

// Business Admin Micro-Transaction Routes
router.post('/templates/:templateId/create-order', protect, createTemplateOrder);
router.post('/templates/verify-payment', protect, verifyTemplatePayment);

// Root Admin Pricing, Feature Matrix, Template Store & Orders
router.get('/admin/plans', protect, authorize('root_admin'), getAllPlansAdmin);
router.post('/admin/plans', protect, authorize('root_admin'), createPlan);
router.put('/admin/plans/:id', protect, authorize('root_admin'), updatePlan);
router.delete('/admin/plans/:id', protect, authorize('root_admin'), deletePlan);

router.get('/admin/templates', protect, authorize('root_admin'), getAllTemplatesAdmin);
router.post('/admin/templates', protect, authorize('root_admin'), createTemplateItem);
router.put('/admin/templates/:id', protect, authorize('root_admin'), updateTemplateItem);
router.delete('/admin/templates/:id', protect, authorize('root_admin'), deleteTemplateItem);

router.get('/admin/orders', protect, authorize('root_admin'), getAllOrdersAdmin);

module.exports = router;