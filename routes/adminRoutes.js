const express = require('express');
const router = express.Router();
const {
  getPublicConfig,
  updateSystemConfig,
  getPlatformStats,
  getAnalytics,
  getAuditLogs,
  impersonateTenant,
  getAllUsers,
  createTenant,
  createTempAdmin,
  updateUserPlan,
  resetUserPassword,
  toggleUserStatus,
  deleteUser,
  getGlobalData,
} = require('../controllers/adminController');
const { protect, authorize } = require('../middleware/authMiddleware');

router.get('/public-config', getPublicConfig);

// Read-Only Admin Routes (Root Admin + Temp Admin)
router.get('/stats', protect, authorize('root_admin', 'temp_admin'), getPlatformStats);
router.get('/analytics', protect, authorize('root_admin', 'temp_admin'), getAnalytics);
router.get('/audit-logs', protect, authorize('root_admin', 'temp_admin'), getAuditLogs);
router.get('/global-data', protect, authorize('root_admin', 'temp_admin'), getGlobalData);
router.get('/users', protect, authorize('root_admin', 'temp_admin'), getAllUsers);

// Master Control Routes (STRICTLY Root Admin ONLY)
router.use(protect, authorize('root_admin'));

router.put('/config', updateSystemConfig);
router.post('/users', createTenant);
router.post('/temp-admins', createTempAdmin);
router.post('/users/:id/impersonate', impersonateTenant);
router.put('/users/:id/plan', updateUserPlan);
router.put('/users/:id/reset-password', resetUserPassword);
router.put('/users/:id/toggle', toggleUserStatus);
router.delete('/users/:id', deleteUser);

module.exports = router;