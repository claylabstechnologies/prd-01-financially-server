const express = require('express');
const router = express.Router();
const {
  getInvoices,
  createInvoice,
  updateInvoice,
  deleteInvoice,
  updatePayment,
  sendInvoicePDF,
  sendReminder,
  triggerAutoReminders,
} = require('../controllers/invoiceController');
const { protect } = require('../middleware/authMiddleware');
const { requirePlanFeature } = require('../middleware/planGuard');

router.use(protect);

router.route('/').get(getInvoices).post(createInvoice);
router.route('/:id').put(updateInvoice).delete(deleteInvoice);
router.put('/:id/pay', updatePayment);

router.post(
  '/:id/remind',
  requirePlanFeature('enableEmailReminders', 'Automated Email Reminders'),
  sendReminder
);

router.post(
  '/auto-remind',
  requirePlanFeature('enableEmailReminders', 'Automated Email Reminders'),
  triggerAutoReminders
);

router.post('/send-email', sendInvoicePDF);

module.exports = router;