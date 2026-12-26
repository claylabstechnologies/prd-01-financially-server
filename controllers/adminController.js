const jwt = require('jsonwebtoken');
const User = require('../models/User');
const Client = require('../models/Client');
const Quotation = require('../models/Quotation');
const Invoice = require('../models/Invoice');
const SystemConfig = require('../models/SystemConfig');
const AuditLog = require('../models/AuditLog');

// Plan monthly pricing (INR) for MRR calculation
const PLAN_PRICES = {
  Free: 0,
  Pro: 999,
  Enterprise: 2999,
};

// Helper: Record an Audit Log
const recordAudit = async (actor, action, target, details = '', severity = 'info') => {
  try {
    await AuditLog.create({
      action,
      actorName: actor?.name || 'Root Admin',
      actorEmail: actor?.email || 'system@financialy.com',
      target,
      details,
      severity,
    });
  } catch (err) {
    console.error('Audit log error:', err.message);
  }
};

// Helper: Ensure single SystemConfig document exists
const getOrCreateConfig = async () => {
  let config = await SystemConfig.findOne();
  if (!config) config = await SystemConfig.create({});
  return config;
};

// GET /api/admin/public-config
const getPublicConfig = async (req, res) => {
  try {
    const config = await getOrCreateConfig();
    res.status(200).json(config);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// PUT /api/admin/config
const updateSystemConfig = async (req, res) => {
  try {
    const config = await getOrCreateConfig();
    const {
      maintenanceMode,
      allowNewRegistrations,
      enableAutoQuoteEngine,
      enableEmailReminders,
      broadcastBanner,
    } = req.body;

    if (maintenanceMode !== undefined) config.maintenanceMode = maintenanceMode;
    if (allowNewRegistrations !== undefined) config.allowNewRegistrations = allowNewRegistrations;
    if (enableAutoQuoteEngine !== undefined) config.enableAutoQuoteEngine = enableAutoQuoteEngine;
    if (enableEmailReminders !== undefined) config.enableEmailReminders = enableEmailReminders;
    if (broadcastBanner) config.broadcastBanner = broadcastBanner;

    await config.save();

    await recordAudit(
      req.user,
      'Updated System Config',
      'Global Platform',
      `Maintenance: ${config.maintenanceMode ? 'ON' : 'OFF'} | Banner: ${config.broadcastBanner?.enabled ? 'ON' : 'OFF'}`,
      config.maintenanceMode ? 'danger' : 'info'
    );

    res.status(200).json(config);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// GET /api/admin/stats
const getPlatformStats = async (req, res) => {
  try {
    const [totalUsers, activeUsers, totalClients, totalQuotes, invoices] = await Promise.all([
      User.countDocuments({ role: 'business_admin' }),
      User.countDocuments({ role: 'business_admin', isActive: true }),
      Client.countDocuments(),
      Quotation.countDocuments(),
      Invoice.find().select('totalAmount paid pending'),
    ]);

    const totalRevenueBilled = invoices.reduce((sum, i) => sum + (Number(i.totalAmount) || 0), 0);
    const totalRevenueCollected = invoices.reduce((sum, i) => sum + (Number(i.paid) || 0), 0);

    res.status(200).json({
      totalTenants: totalUsers,
      activeTenants: activeUsers,
      suspendedTenants: totalUsers - activeUsers,
      totalClients,
      totalQuotes,
      totalInvoices: invoices.length,
      totalRevenueBilled,
      totalRevenueCollected,
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// GET /api/admin/analytics — MRR, Plan Distribution & 6-Month Growth Trend
const getAnalytics = async (req, res) => {
  try {
    const tenants = await User.find({ role: 'business_admin' }).select('plan isActive createdAt name companyName');

    // 1. Current Active MRR & Plan Breakdown
    let totalMRR = 0;
    const planCounts = { Free: 0, Pro: 0, Enterprise: 0 };

    tenants.forEach((t) => {
      const plan = t.plan || 'Pro';
      planCounts[plan] = (planCounts[plan] || 0) + 1;
      if (t.isActive) {
        totalMRR += PLAN_PRICES[plan] || 0;
      }
    });

    const planDistribution = Object.entries(planCounts).map(([name, count]) => ({
      name,
      count,
      revenue: count * (PLAN_PRICES[name] || 0),
    }));

    // 2. Last 6 Months Signup & Cumulative MRR Trend
    const now = new Date();
    const monthlyTrend = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const nextMonth = new Date(now.getFullYear(), now.getMonth() - i + 1, 1);
      const label = d.toLocaleString('en-IN', { month: 'short', year: '2-digit' });

      const newSignups = tenants.filter(
        (t) => new Date(t.createdAt) >= d && new Date(t.createdAt) < nextMonth
      ).length;

      const cumulativeTenants = tenants.filter(
        (t) => new Date(t.createdAt) < nextMonth && t.isActive
      );
      const monthMRR = cumulativeTenants.reduce(
        (sum, t) => sum + (PLAN_PRICES[t.plan || 'Pro'] || 0),
        0
      );

      monthlyTrend.push({ month: label, signups: newSignups, mrr: monthMRR });
    }

    res.status(200).json({
      totalMRR,
      arr: totalMRR * 12,
      planDistribution,
      monthlyTrend,
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// GET /api/admin/audit-logs — Latest 100 Platform Events
const getAuditLogs = async (req, res) => {
  try {
    const logs = await AuditLog.find().sort({ createdAt: -1 }).limit(100);
    res.status(200).json(logs);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// POST /api/admin/users/:id/impersonate — Login as a Business Admin
const impersonateTenant = async (req, res) => {
  try {
    const targetUser = await User.findById(req.params.id).select('-password');
    if (!targetUser) return res.status(404).json({ message: 'User not found' });
    if (targetUser.role === 'root_admin') {
      return res.status(400).json({ message: 'Cannot impersonate another Root Admin' });
    }

    const token = jwt.sign(
      { id: targetUser._id, role: targetUser.role, impersonatedBy: req.user._id },
      process.env.JWT_SECRET,
      { expiresIn: '2h' }
    );

    await recordAudit(
      req.user,
      'Tenant Impersonation',
      targetUser.email,
      `Root Admin logged into ${targetUser.companyName || targetUser.name}'s workspace`,
      'warning'
    );

    res.status(200).json({
      _id: targetUser._id,
      name: targetUser.name,
      email: targetUser.email,
      role: targetUser.role,
      companyName: targetUser.companyName,
      plan: targetUser.plan,
      token,
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// POST /api/admin/temp-admins — Root Admin creates a restricted Temporary Admin
const createTempAdmin = async (req, res) => {
  try {
    const { name, email, password, expiresInHours = 24 } = req.body;
    if (!name || !email || !password) {
      return res.status(400).json({ message: 'Name, email, and password are required' });
    }

    const exists = await User.findOne({ email });
    if (exists) return res.status(400).json({ message: 'Email already in use' });

    const expiresAt = new Date(Date.now() + Number(expiresInHours) * 60 * 60 * 1000);

    const tempUser = await User.create({
      name,
      email,
      password,
      role: 'temp_admin',
      companyName: 'Temporary Admin Access',
      isActive: true,
      expiresAt,
    });

    await recordAudit(
      req.user,
      'Created Temp Admin',
      email,
      `Valid for ${expiresInHours} hours (until ${expiresAt.toLocaleString('en-IN')})`,
      'warning'
    );

    const safeUser = tempUser.toObject();
    delete safeUser.password;
    res.status(201).json(safeUser);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// GET /api/admin/users
const getAllUsers = async (req, res) => {
  try {
    const users = await User.find().select('-password').sort({ createdAt: -1 });
    res.status(200).json(users);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// POST /api/admin/users
const createTenant = async (req, res) => {
  try {
    const { name, email, password, companyName, plan } = req.body;
    if (!name || !email || !password) {
      return res.status(400).json({ message: 'Name, email, and password are required' });
    }

    const exists = await User.findOne({ email });
    if (exists) return res.status(400).json({ message: 'Email already registered' });

    const user = await User.create({
      name,
      email,
      password,
      companyName: companyName || '',
      role: 'business_admin',
      plan: plan || 'Pro',
      isActive: true,
    });

    await recordAudit(req.user, 'Created Tenant', email, `Plan: ${user.plan} | Company: ${user.companyName || 'N/A'}`, 'info');

    const safeUser = user.toObject();
    delete safeUser.password;
    res.status(201).json(safeUser);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// PUT /api/admin/users/:id/plan
const updateUserPlan = async (req, res) => {
  try {
    const { plan } = req.body;
    const user = await User.findByIdAndUpdate(
      req.params.id,
      { plan },
      { returnDocument: 'after' }
    ).select('-password');

    if (!user) return res.status(404).json({ message: 'User not found' });

    await recordAudit(req.user, 'Changed Plan', user.email, `Updated subscription to ${plan}`, 'info');
    res.status(200).json(user);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// PUT /api/admin/users/:id/reset-password
const resetUserPassword = async (req, res) => {
  try {
    const { newPassword } = req.body;
    if (!newPassword || newPassword.length < 6) {
      return res.status(400).json({ message: 'Password must be at least 6 characters' });
    }

    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ message: 'User not found' });

    user.password = newPassword;
    await user.save();

    await recordAudit(req.user, 'Force Password Reset', user.email, 'Password manually reset by Root Admin', 'warning');
    res.status(200).json({ message: `Password reset successfully for ${user.email}` });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// PUT /api/admin/users/:id/toggle
const toggleUserStatus = async (req, res) => {
  try {
    if (req.params.id === req.user._id.toString()) {
      return res.status(400).json({ message: 'You cannot suspend your own Root Admin account.' });
    }

    const user = await User.findById(req.params.id).select('-password');
    if (!user) return res.status(404).json({ message: 'User not found' });

    user.isActive = !user.isActive;
    await user.save();

    await recordAudit(
      req.user,
      user.isActive ? 'Activated Tenant' : 'Suspended Tenant',
      user.email,
      `Account status changed to ${user.isActive ? 'Active' : 'Suspended'}`,
      user.isActive ? 'info' : 'danger'
    );

    res.status(200).json(user);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// DELETE /api/admin/users/:id
const deleteUser = async (req, res) => {
  try {
    if (req.params.id === req.user._id.toString()) {
      return res.status(400).json({ message: 'You cannot delete your own Root Admin account.' });
    }

    const deleted = await User.findByIdAndDelete(req.params.id);
    if (!deleted) return res.status(404).json({ message: 'User not found' });

    await recordAudit(req.user, 'Deleted Tenant', deleted.email, `Permanently removed ${deleted.name}`, 'danger');
    res.status(200).json({ message: 'Account deleted successfully' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// GET /api/admin/global-data
const getGlobalData = async (req, res) => {
  try {
    const [clients, quotations, invoices] = await Promise.all([
      Client.find().sort({ createdAt: -1 }).limit(50),
      Quotation.find().sort({ createdAt: -1 }).limit(50),
      Invoice.find().sort({ createdAt: -1 }).limit(50),
    ]);
    res.status(200).json({ clients, quotations, invoices });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

module.exports = {
  getPublicConfig,
  updateSystemConfig,
  getPlatformStats,
  getAnalytics,
  getAuditLogs,
  impersonateTenant,
  getAllUsers,
  createTenant,
  updateUserPlan,
  resetUserPassword,
  toggleUserStatus,
  deleteUser,
  getGlobalData,
  createTempAdmin,
};