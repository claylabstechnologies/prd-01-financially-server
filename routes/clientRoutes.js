const express = require('express');
const router = express.Router();
const {
  getClients,
  createClient,
  updateClient,
  deleteClient
} = require('../controllers/clientController');
const { protect } = require('../middleware/authMiddleware');
const { checkClientLimit } = require('../middleware/planGuard');

router.use(protect);
router.route('/').get(getClients).post(createClient);
router.route('/:id').put(updateClient).delete(deleteClient);
router.post('/', protect, checkClientLimit, createClient);

module.exports = router;