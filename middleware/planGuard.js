const User = require('../models/User');
const Plan = require('../models/Plan');
const Client = require('../models/Client');
const Quotation = require('../models/Quotation');

// Helper: Resolve active plan limits for a Business Admin
const getEffectiveLimits = async (userId) => {
  const user = await User.findById(userId).populate('planId');
  if (!user) return null;

  // Root Admin bypasses all limits
  if (user.role === 'root_admin') {
    return {
      unlimited: true,
      planName: 'Root Master',
      maxClients: -1,
      maxQuotesPerMonth: -1,
      enablePythonQuoteEngine: true,
      enableEmailReminders: true,
      enableCustomBranding: true,
      enableUpiQr: true,
    };
  }

  // Check if recurring subscription has expired
  if (
    user.billingCycle !== 'one_time' &&
    user.subscriptionEndsAt &&
    new Date() > new Date(user.subscriptionEndsAt)
  ) {
    return {
      expired: true,
      planName: `${user.plan || 'Plan'} (Expired)`,
      maxClients: 3,
      maxQuotesPerMonth: 5,
      enablePythonQuoteEngine: false,
      enableEmailReminders: false,
      enableCustomBranding: false,
      enableUpiQr: false,
    };
  }

  // 1. Linked Plan document (Purchased via Landing Page Checkout)
  if (user.planId && user.planId.features) {
    const f = user.planId.features;
    return {
      expired: false,
      planName: user.planId.name || user.plan || 'Pro',
      maxClients: f.maxClients ?? 10,
      maxQuotesPerMonth: f.maxQuotesPerMonth ?? 20,
      enablePythonQuoteEngine: Boolean(f.enablePythonQuoteEngine),
      enableEmailReminders: Boolean(f.enableEmailReminders),
      enableCustomBranding: f.enableCustomBranding ?? true,
      enableUpiQr: f.enableUpiQr ?? true,
    };
  }

  // 2. Match DB Plan by name if assigned via Root Admin
  const planLabel = (user.plan || '').trim().toLowerCase();
  if (planLabel) {
    const matchedPlan = await Plan.findOne({
      name: { $regex: new RegExp(`^${user.plan.trim()}$`, 'i') },
    });
    if (matchedPlan && matchedPlan.features) {
      const f = matchedPlan.features;
      return {
        expired: false,
        planName: matchedPlan.name,
        maxClients: f.maxClients ?? -1,
        maxQuotesPerMonth: f.maxQuotesPerMonth ?? -1,
        enablePythonQuoteEngine: Boolean(f.enablePythonQuoteEngine),
        enableEmailReminders: Boolean(f.enableEmailReminders),
        enableCustomBranding: f.enableCustomBranding ?? true,
        enableUpiQr: f.enableUpiQr ?? true,
      };
    }
  }

  // 3. Built-in tier mapping for Root Admin manual plans ('Enterprise', 'Pro', 'Lifetime')
  const isProOrEnterprise =
    planLabel.includes('enterprise') ||
    planLabel.includes('pro') ||
    planLabel.includes('lifetime');

  if (isProOrEnterprise) {
    return {
      expired: false,
      planName: user.plan || 'Enterprise',
      maxClients: -1,
      maxQuotesPerMonth: -1,
      enablePythonQuoteEngine: true,
      enableEmailReminders: true,
      enableCustomBranding: true,
      enableUpiQr: true,
    };
  }

  // Default Free / Starter tier limits
  return {
    expired: false,
    planName: user.plan || 'Free',
    maxClients: 5,
    maxQuotesPerMonth: 10,
    enablePythonQuoteEngine: false,
    enableEmailReminders: false,
    enableCustomBranding: true,
    enableUpiQr: true,
  };
};

// Middleware 1: Enforce Max Clients Limit on POST /api/clients
const checkClientLimit = async (req, res, next) => {
  try {
    const limits = await getEffectiveLimits(req.user._id);
    if (!limits) return res.status(401).json({ message: 'User not found' });
    if (limits.unlimited || limits.maxClients === -1) return next();

    const currentClients = await Client.countDocuments({ userId: req.user._id });
    if (currentClients >= limits.maxClients) {
      return res.status(403).json({
        message: `Your ${limits.planName} plan allows up to ${limits.maxClients} clients. Upgrade to Pro for unlimited clients.`,
        upgradeRequired: true,
      });
    }
    next();
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Middleware 2: Enforce Monthly Quotations Limit on POST /api/quotations
const checkMonthlyQuoteLimit = async (req, res, next) => {
  try {
    const limits = await getEffectiveLimits(req.user._id);
    if (!limits) return res.status(401).json({ message: 'User not found' });
    if (limits.unlimited || limits.maxQuotesPerMonth === -1) return next();

    const startOfMonth = new Date();
    startOfMonth.setDate(1);
    startOfMonth.setHours(0, 0, 0, 0);

    const quotesThisMonth = await Quotation.countDocuments({
      userId: req.user._id,
      createdAt: { $gte: startOfMonth },
    });

    if (quotesThisMonth >= limits.maxQuotesPerMonth) {
      return res.status(403).json({
        message: `Monthly limit of ${limits.maxQuotesPerMonth} quotations reached on your ${limits.planName} plan. Upgrade to unlock unlimited quotes.`,
        upgradeRequired: true,
      });
    }
    next();
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Middleware 3: Enforce Feature Toggles (Python Engine / Email Reminders)
const requirePlanFeature = (featureKey, friendlyName) => async (req, res, next) => {
  try {
    const limits = await getEffectiveLimits(req.user._id);
    if (!limits) return res.status(401).json({ message: 'User not found' });
    if (limits.unlimited || limits[featureKey]) return next();

    return res.status(403).json({
      message: `${friendlyName} is locked on your ${limits.planName} plan. Upgrade to Pro Agency to unlock it.`,
      upgradeRequired: true,
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

module.exports = {
  getEffectiveLimits,
  checkClientLimit,
  checkMonthlyQuoteLimit,
  requirePlanFeature,
};