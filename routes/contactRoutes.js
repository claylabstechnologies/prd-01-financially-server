const express = require('express');
const router = express.Router();
const {
  submitContactForm,
  getAllContactLeads,
  updateContactLead,
  replyToContactLead,
  convertLeadToTrial,
  deleteContactLead,
} = require('../controllers/contactController');
const { protect } = require('../middleware/authMiddleware');

const rootOnly = (req, res, next) => {
  if (req.user?.role !== 'root_admin') {
    return res.status(403).json({ message: 'Access denied. Root Admin privileges required.' });
  }
  next();
};

// Public landing page inquiry submission
router.post('/', submitContactForm);

// Root Admin Leads Inbox & Trial Provisioning
router.get('/admin', protect, rootOnly, getAllContactLeads);
router.put('/admin/:id', protect, rootOnly, updateContactLead);
router.post('/admin/:id/reply', protect, rootOnly, replyToContactLead);
router.post('/admin/:id/convert-trial', protect, rootOnly, convertLeadToTrial);
router.delete('/admin/:id', protect, rootOnly, deleteContactLead);

module.exports = router;