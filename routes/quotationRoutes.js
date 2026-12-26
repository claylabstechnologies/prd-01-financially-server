const express = require('express');
const router = express.Router();
const {
  getQuotations,
  createQuotation,
  updateQuotation,
  deleteQuotation,
  generateAIQuotation,
  sendQuotationEmail,
} = require('../controllers/quotationController');
const { protect } = require('../middleware/authMiddleware');
const { checkMonthlyQuoteLimit, requirePlanFeature } = require('../middleware/planGuard');

router.use(protect);

router
  .route('/')
  .get(getQuotations)
  .post(checkMonthlyQuoteLimit, createQuotation);

router
  .route('/:id')
  .put(updateQuotation)
  .delete(deleteQuotation);

router.post(
  '/generate-ai',
  requirePlanFeature('enablePythonQuoteEngine', 'Python Smart Quotation Engine'),
  generateAIQuotation
);

router.post('/send-email', sendQuotationEmail);

module.exports = router;