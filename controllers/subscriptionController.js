const crypto = require('crypto');
const nodemailer = require('nodemailer');
const Plan = require('../models/Plan');
const TemplateItem = require('../models/TemplateItem');
const Order = require('../models/Order');
const User = require('../models/User');
const AuditLog = require('../models/AuditLog');

const hasRazorpayKeys = () =>
  Boolean(process.env.RAZORPAY_KEY_ID?.trim() && process.env.RAZORPAY_KEY_SECRET?.trim());

const createMailTransporter = () => {
  if (!process.env.EMAIL_USER || !process.env.EMAIL_PASS) return null;
  return nodemailer.createTransport({
    service: process.env.EMAIL_SERVICE || 'gmail',
    auth: {
      user: process.env.EMAIL_USER,
      pass: process.env.EMAIL_PASS,
    },
  });
};

const sendEmailSafe = async (mailOptions) => {
  try {
    const transporter = createMailTransporter();
    if (!transporter || !mailOptions.to) return false;
    await transporter.sendMail({
      from: process.env.EMAIL_USER,
      ...mailOptions,
    });
    return true;
  } catch (err) {
    console.warn('Subscription email skipped:', err.message);
    return false;
  }
};

// Cryptographically safe 10-character temporary password
const generateTempPassword = () => {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789@#$';
  let pwd = '';
  for (let i = 0; i < 10; i++) {
    pwd += chars.charAt(crypto.randomInt(0, chars.length));
  }
  return pwd;
};

// Constant-time hex string comparison to prevent timing attacks
const timingSafeEqualHex = (expected, actual) => {
  if (typeof expected !== 'string' || typeof actual !== 'string') return false;
  const bufA = Buffer.from(expected, 'utf8');
  const bufB = Buffer.from(actual, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
};

// Create official Razorpay Order using Basic Auth (throws on failure when keys are set)
const createRazorpayOrder = async ({ amountINR, receipt, notes = {} }) => {
  const keyId = process.env.RAZORPAY_KEY_ID.trim();
  const keySecret = process.env.RAZORPAY_KEY_SECRET.trim();
  const authHeader = Buffer.from(`${keyId}:${keySecret}`).toString('base64');

  const rzpRes = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${authHeader}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      amount: Math.round(Number(amountINR) * 100), // convert INR to paise
      currency: 'INR',
      receipt: String(receipt).slice(0, 40),
      notes,
    }),
  });

  const rzpData = await rzpRes.json().catch(() => ({}));
  if (!rzpRes.ok || !rzpData.id) {
    const reason =
      rzpData?.error?.description ||
      rzpData?.error?.reason ||
      `Razorpay API returned HTTP ${rzpRes.status}`;
    throw new Error(`Razorpay order creation failed: ${reason}`);
  }

  return rzpData;
};

const verifyRazorpayCheckoutSignature = (gatewayOrderId, gatewayPaymentId, signature) => {
  if (!process.env.RAZORPAY_KEY_SECRET?.trim()) {
    return { ok: false, status: 500, message: 'RAZORPAY_KEY_SECRET is not configured on server.' };
  }
  if (!gatewayPaymentId || !signature) {
    return { ok: false, status: 400, message: 'Missing Razorpay payment ID or signature.' };
  }
  const expectedSig = crypto
    .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET.trim())
    .update(`${gatewayOrderId}|${gatewayPaymentId}`)
    .digest('hex');

  if (!timingSafeEqualHex(expectedSig, signature)) {
    return { ok: false, status: 400, message: 'Payment signature verification failed.' };
  }
  return { ok: true };
};

// Shared idempotent fulfillment for subscription orders (used by both verify endpoint & webhook)
const fulfillSubscriptionOrder = async ({ orderId, gatewayPaymentId }) => {
  const paymentId = gatewayPaymentId || `pay_sandbox_${Date.now()}`;

  // Atomic claim ensures /verify-payment and /webhook cannot double-provision
  const order = await Order.findOneAndUpdate(
    { _id: orderId, status: { $ne: 'paid' } },
    { $set: { status: 'paid', gatewayPaymentId: paymentId } },
    { returnDocument: 'after' }
  ).populate('planId');

  if (!order) {
    const existing = await Order.findById(orderId);
    return {
      alreadyProcessed: true,
      order: existing,
      isNewAccount: false,
      tempPassword: null,
      emailSent: false,
    };
  }

  let isNewAccount = false;
  let tempPassword = null;
  let user = null;

  try {
    let subscriptionEndsAt = null;
    if (order.billingCycle === 'monthly') {
      subscriptionEndsAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    } else if (order.billingCycle === 'yearly') {
      subscriptionEndsAt = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);
    }

    user = await User.findOne({ email: order.customerEmail });

    if (!user) {
      isNewAccount = true;
      tempPassword = generateTempPassword();
      user = await User.create({
        name: order.customerName,
        email: order.customerEmail,
        password: tempPassword,
        role: 'business_admin',
        companyName: order.companyName,
        plan: order.planName,
        planId: order.planId?._id || null,
        billingCycle: order.billingCycle,
        subscriptionEndsAt,
        mustChangePassword: true,
        isActive: true,
      });
    } else {
      user.plan = order.planName;
      user.planId = order.planId?._id || null;
      user.billingCycle = order.billingCycle;
      user.subscriptionEndsAt = subscriptionEndsAt;
      user.isActive = true;
      await user.save();
    }

    order.userId = user._id;
    await order.save();
  } catch (provisionErr) {
    // Roll back order claim so a retry or webhook can safely re-attempt
    await Order.findByIdAndUpdate(order._id, { $set: { status: 'created' } });
    throw provisionErr;
  }

  await AuditLog.create({
    action: 'Subscription Purchased',
    actorName: order.customerName,
    actorEmail: order.customerEmail,
    target: `${order.planName} (${order.billingCycle})`,
    details: `Paid ₹${Number(order.amount).toLocaleString('en-IN')} | Payment ID: ${paymentId}`,
    severity: 'info',
  }).catch((err) => console.warn('AuditLog skipped:', err.message));

  const loginUrl = `${(process.env.CLIENT_URL || 'http://localhost:5173').replace(/\/+$/, '')}/login`;

  const emailSent = await sendEmailSafe({
    to: order.customerEmail,
    subject: `Welcome to Financialy! Your ${order.planName} Workspace Credentials`,
    html: `
      <div style="font-family: sans-serif; max-width: 540px; margin: auto; padding: 28px; border: 1px solid #e5e7eb; border-radius: 14px;">
        <h2 style="color: #2563eb; margin-bottom: 6px;">Welcome to Financialy, ${order.customerName}!</h2>
        <p style="color: #4b5563; font-size: 14px;">
          Your payment of <strong>₹${Number(order.amount).toLocaleString('en-IN')}</strong> for the <strong>${order.planName}</strong> plan is confirmed.
        </p>
        <p style="color: #6b7280; font-size: 12px; margin-top: 4px;">
          Reference / Payment ID: <code>${paymentId}</code>
        </p>
        <div style="margin: 20px 0; padding: 18px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px;">
          <p style="margin: 0 0 8px; font-size: 13px; color: #64748b; text-transform: uppercase; font-weight: bold;">Your Workspace Credentials</p>
          <p style="margin: 6px 0; font-size: 14px;"><strong>Login URL:</strong> <a href="${loginUrl}">${loginUrl}</a></p>
          <p style="margin: 6px 0; font-size: 14px;"><strong>User ID (Email):</strong> ${order.customerEmail}</p>
          ${
            isNewAccount
              ? `<p style="margin: 6px 0; font-size: 14px;"><strong>Temporary Password:</strong> <code style="background:#e2e8f0;padding:2px 6px;border-radius:4px;font-weight:bold;">${tempPassword}</code></p>`
              : `<p style="margin: 6px 0; font-size: 13px; color: #059669;">Your existing account has been upgraded to ${order.planName}.</p>`
          }
        </div>
        <p style="color: #6b7280; font-size: 12px;">
          For security, please set your own permanent password after logging in. You can reset your email or password anytime using OTP verification.
        </p>
      </div>
    `,
  });

  return { alreadyProcessed: false, order, isNewAccount, tempPassword, emailSent };
};

// Shared idempotent fulfillment for template store add-ons
const fulfillTemplateOrder = async ({ orderId, gatewayPaymentId }) => {
  const paymentId = gatewayPaymentId || `tpl_pay_${Date.now()}`;

  const order = await Order.findOneAndUpdate(
    { _id: orderId, status: { $ne: 'paid' } },
    { $set: { status: 'paid', gatewayPaymentId: paymentId } },
    { returnDocument: 'after' }
  ).populate('templateId');

  if (!order) {
    const existing = await Order.findById(orderId);
    const owner = existing?.userId ? await User.findById(existing.userId) : null;
    return {
      alreadyProcessed: true,
      order: existing,
      unlockedTemplates: owner?.unlockedTemplates || [],
    };
  }

  let user = null;
  try {
    user = await User.findById(order.userId);
    if (!user) throw new Error('Order owner account not found.');

    if (!Array.isArray(user.unlockedTemplates)) {
      user.unlockedTemplates = ['classic-blue'];
    }
    const slug = order.templateId?.slug;
    if (slug && !user.unlockedTemplates.includes(slug)) {
      user.unlockedTemplates.push(slug);
      await user.save();
    }
  } catch (unlockErr) {
    await Order.findByIdAndUpdate(order._id, { $set: { status: 'created' } });
    throw unlockErr;
  }

  await AuditLog.create({
    action: 'Template Unlocked',
    actorName: user.name,
    actorEmail: user.email,
    target: order.templateName,
    details: `Micro-transaction ₹${Number(order.amount).toLocaleString('en-IN')} | Payment ID: ${paymentId}`,
    severity: 'info',
  }).catch((err) => console.warn('AuditLog skipped:', err.message));

  return {
    alreadyProcessed: false,
    order,
    unlockedTemplates: user.unlockedTemplates,
  };
};

// Helper: Seed default Plans & PDF Templates on first run
const ensureDefaultsSeeded = async () => {
  const planCount = await Plan.countDocuments();
  if (planCount === 0) {
    await Plan.insertMany([
      {
        name: 'Starter Freelancer',
        slug: 'starter',
        tagline: 'Essential invoicing & client tracking for solo freelancers',
        billingType: 'recurring',
        monthlyPrice: 499,
        yearlyPrice: 4999,
        badge: '',
        sortOrder: 1,
        features: {
          maxClients: 10,
          maxQuotesPerMonth: 20,
          enablePythonQuoteEngine: false,
          enableEmailReminders: false,
          enableCustomBranding: true,
          enableUpiQr: true,
        },
        highlights: [
          'Up to 10 Active Clients',
          '20 Quotations & Invoices / month',
          'Branded Vector PDF Exports',
          'Scannable UPI QR Codes',
          'Payment Proof Screenshot Audit',
        ],
      },
      {
        name: 'Pro Agency',
        slug: 'pro-agency',
        tagline: 'Full automation with Python 3-tier quotation engine & reminders',
        billingType: 'recurring',
        monthlyPrice: 999,
        yearlyPrice: 9999,
        badge: 'Most Popular',
        sortOrder: 2,
        features: {
          maxClients: -1,
          maxQuotesPerMonth: -1,
          enablePythonQuoteEngine: true,
          enableEmailReminders: true,
          enableCustomBranding: true,
          enableUpiQr: true,
        },
        highlights: [
          'Unlimited Clients & Projects',
          'Python 3-Tier Smart Quotation Engine',
          'Automated Email & Due Reminders',
          'Custom Rate Card & Tech Preferences',
          'Priority Support & Analytics',
        ],
      },
      {
        name: 'Founding Lifetime',
        slug: 'founding-lifetime',
        tagline: 'One-time payment. Lifetime access for early-bird agencies.',
        billingType: 'one_time',
        oneTimePrice: 14999,
        badge: 'Limited Offer',
        sortOrder: 3,
        features: {
          maxClients: -1,
          maxQuotesPerMonth: -1,
          enablePythonQuoteEngine: true,
          enableEmailReminders: true,
          enableCustomBranding: true,
          enableUpiQr: true,
        },
        highlights: [
          'Pay Once, Own Forever (Zero Monthly Fees)',
          'All Pro Agency Features Unlocked',
          'Unlimited Clients, Quotes & Invoices',
          'Free Future Feature Updates',
          'VIP Onboarding Support',
        ],
      },
    ]);
  }

  const templateCount = await TemplateItem.countDocuments();
  if (templateCount === 0) {
    await TemplateItem.insertMany([
      {
        name: 'Classic Royal Blue',
        slug: 'classic-blue',
        category: 'both',
        description: 'Clean, structured agency layout with crisp blue accents.',
        price: 0,
        accentColor: '#2563eb',
        layoutStyle: 'classic',
      },
      {
        name: 'Executive Obsidian',
        slug: 'executive-obsidian',
        category: 'both',
        description: 'High-contrast dark slate header tailored for enterprise proposals.',
        price: 149,
        accentColor: '#0f172a',
        layoutStyle: 'executive',
      },
      {
        name: 'Emerald Studio Pro',
        slug: 'emerald-studio',
        category: 'both',
        description: 'Modern design studio layout with emerald highlights & clean typography.',
        price: 199,
        accentColor: '#059669',
        layoutStyle: 'modern',
      },
      {
        name: 'Minimalist Monochrome',
        slug: 'minimalist-mono',
        category: 'both',
        description: 'Ultra-clean Swiss-grid inspired layout for consultants & architects.',
        price: 249,
        accentColor: '#18181b',
        layoutStyle: 'minimal',
      },
    ]);
  }
};

// GET /api/subscriptions/public — Public Plans & Templates for Landing Page
const getPublicCatalog = async (req, res) => {
  try {
    await ensureDefaultsSeeded();
    const [plans, templates] = await Promise.all([
      Plan.find({ isActive: true }).sort({ sortOrder: 1, createdAt: 1 }),
      TemplateItem.find({ isActive: true }).sort({ price: 1, createdAt: 1 }),
    ]);
    res.status(200).json({ plans, templates });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// POST /api/subscriptions/create-order — Create Subscription Order (Razorpay, Free, or Sandbox)
const createSubscriptionOrder = async (req, res) => {
  try {
    const { planId, billingCycle = 'monthly', customerName, customerEmail, companyName } = req.body;

    if (!planId || !customerName?.trim() || !customerEmail?.trim()) {
      return res.status(400).json({ message: 'Plan, name, and email are required.' });
    }

    const plan = await Plan.findById(planId);
    if (!plan || !plan.isActive) {
      return res.status(404).json({ message: 'Selected plan not found.' });
    }

    const cycle = plan.billingType === 'one_time' ? 'one_time' : billingCycle;
    const amount = Number(
      cycle === 'one_time'
        ? plan.oneTimePrice
        : cycle === 'yearly'
        ? plan.yearlyPrice
        : plan.monthlyPrice
    );

    if (!Number.isFinite(amount) || amount < 0) {
      return res.status(400).json({ message: 'Invalid plan price configured.' });
    }

    let gatewayOrderId;
    let mode;
    let keyId = '';

    if (amount === 0) {
      gatewayOrderId = `order_free_${Date.now()}_${crypto.randomInt(100, 999)}`;
      mode = 'free';
    } else if (hasRazorpayKeys()) {
      const rzpOrder = await createRazorpayOrder({
        amountINR: amount,
        receipt: `sub_${Date.now()}`,
        notes: {
          orderType: 'subscription',
          planName: plan.name,
          billingCycle: cycle,
          customerEmail: customerEmail.toLowerCase().trim(),
        },
      });
      gatewayOrderId = rzpOrder.id;
      mode = 'razorpay';
      keyId = process.env.RAZORPAY_KEY_ID.trim();
    } else {
      gatewayOrderId = `order_sandbox_${Date.now()}_${crypto.randomInt(100, 999)}`;
      mode = 'sandbox';
    }

    const order = await Order.create({
      orderType: 'subscription',
      customerName: customerName.trim(),
      customerEmail: customerEmail.toLowerCase().trim(),
      companyName: companyName?.trim() || '',
      planId: plan._id,
      planName: plan.name,
      billingCycle: cycle,
      amount,
      gatewayOrderId,
      status: 'created',
    });

    res.status(201).json({
      orderId: order._id,
      gatewayOrderId,
      amount,
      amountPaise: Math.round(amount * 100),
      currency: 'INR',
      keyId,
      mode,
      planName: plan.name,
      billingCycle: cycle,
    });
  } catch (error) {
    console.error('Create Order Error:', error);
    res.status(500).json({ message: error.message });
  }
};

// POST /api/subscriptions/verify-payment — Verify Payment, Provision Account & Email Creds
const verifySubscriptionPayment = async (req, res) => {
  try {
    const { gatewayOrderId, gatewayPaymentId, razorpaySignature } = req.body;
    if (!gatewayOrderId) {
      return res.status(400).json({ message: 'gatewayOrderId is required.' });
    }

    const order = await Order.findOne({ gatewayOrderId, orderType: 'subscription' });
    if (!order) return res.status(404).json({ message: 'Subscription order not found.' });

    if (order.status === 'paid') {
      return res.status(200).json({
        message: 'Order already processed.',
        email: order.customerEmail,
        planName: order.planName,
      });
    }

    const isFreeOrder = gatewayOrderId.startsWith('order_free_') && Number(order.amount) === 0;
    const isSandboxOrder = gatewayOrderId.startsWith('order_sandbox_');

    if (isSandboxOrder && hasRazorpayKeys()) {
      return res.status(400).json({
        message: 'Sandbox orders are disabled while Razorpay keys are active.',
      });
    }

    if (!isFreeOrder && !isSandboxOrder) {
      const check = verifyRazorpayCheckoutSignature(
        gatewayOrderId,
        gatewayPaymentId,
        razorpaySignature
      );
      if (!check.ok) {
        if (check.status === 400) {
          order.status = 'failed';
          await order.save();
        }
        return res.status(check.status).json({ message: check.message });
      }
    }

    const result = await fulfillSubscriptionOrder({
      orderId: order._id,
      gatewayPaymentId,
    });

    res.status(200).json({
      message: result.alreadyProcessed
        ? 'Order already processed.'
        : result.emailSent
        ? 'Subscription activated and credentials emailed!'
        : 'Subscription activated! Email SMTP could not send credentials.',
      email: order.customerEmail,
      planName: order.planName,
      isNewAccount: result.isNewAccount,
      emailSent: result.emailSent,
      sandboxTempPassword: result.isNewAccount && isSandboxOrder ? result.tempPassword : null,
    });
  } catch (error) {
    console.error('Verify Payment Error:', error);
    res.status(500).json({ message: error.message });
  }
};

// --- IN-APP MICRO-TRANSACTIONS (PDF TEMPLATES) ---

// POST /api/subscriptions/templates/:templateId/create-order
const createTemplateOrder = async (req, res) => {
  try {
    const template = await TemplateItem.findById(req.params.templateId);
    if (!template || !template.isActive) {
      return res.status(404).json({ message: 'Template not found.' });
    }

    const amount = Number(template.price || 0);
    if (!Number.isFinite(amount) || amount < 0) {
      return res.status(400).json({ message: 'Invalid template price configured.' });
    }

    let gatewayOrderId;
    let mode;
    let keyId = '';

    if (amount === 0) {
      gatewayOrderId = `tpl_free_${Date.now()}_${crypto.randomInt(100, 999)}`;
      mode = 'free';
    } else if (hasRazorpayKeys()) {
      const rzpOrder = await createRazorpayOrder({
        amountINR: amount,
        receipt: `tpl_${Date.now()}`,
        notes: {
          orderType: 'template',
          templateName: template.name,
          templateSlug: template.slug,
          userId: String(req.user._id),
        },
      });
      gatewayOrderId = rzpOrder.id;
      mode = 'razorpay';
      keyId = process.env.RAZORPAY_KEY_ID.trim();
    } else {
      gatewayOrderId = `tpl_sandbox_${Date.now()}_${crypto.randomInt(100, 999)}`;
      mode = 'sandbox';
    }

    const order = await Order.create({
      orderType: 'template',
      userId: req.user._id,
      customerName: req.user.name,
      customerEmail: req.user.email,
      companyName: req.user.companyName || '',
      templateId: template._id,
      templateName: template.name,
      amount,
      gatewayOrderId,
      status: 'created',
    });

    res.status(201).json({
      orderId: order._id,
      gatewayOrderId,
      amount,
      amountPaise: Math.round(amount * 100),
      currency: 'INR',
      keyId,
      mode,
      templateName: template.name,
      templateSlug: template.slug,
    });
  } catch (error) {
    console.error('Create Template Order Error:', error);
    res.status(500).json({ message: error.message });
  }
};

// POST /api/subscriptions/templates/verify-payment
const verifyTemplatePayment = async (req, res) => {
  try {
    const { gatewayOrderId, gatewayPaymentId, razorpaySignature } = req.body;
    if (!gatewayOrderId) {
      return res.status(400).json({ message: 'gatewayOrderId is required.' });
    }

    const order = await Order.findOne({ gatewayOrderId, orderType: 'template' });
    if (!order) return res.status(404).json({ message: 'Template order not found.' });

    if (String(order.userId) !== String(req.user._id)) {
      return res.status(403).json({ message: 'You are not authorized to verify this order.' });
    }

    if (order.status === 'paid') {
      const owner = await User.findById(req.user._id);
      return res.status(200).json({
        message: `${order.templateName} template already unlocked!`,
        unlockedTemplates: owner?.unlockedTemplates || [],
      });
    }

    const isFreeOrder = gatewayOrderId.startsWith('tpl_free_') && Number(order.amount) === 0;
    const isSandboxOrder = gatewayOrderId.startsWith('tpl_sandbox_');

    if (isSandboxOrder && hasRazorpayKeys()) {
      return res.status(400).json({
        message: 'Sandbox template orders are disabled while Razorpay keys are active.',
      });
    }

    if (!isFreeOrder && !isSandboxOrder) {
      const check = verifyRazorpayCheckoutSignature(
        gatewayOrderId,
        gatewayPaymentId,
        razorpaySignature
      );
      if (!check.ok) {
        if (check.status === 400) {
          order.status = 'failed';
          await order.save();
        }
        return res.status(check.status).json({ message: check.message });
      }
    }

    const result = await fulfillTemplateOrder({
      orderId: order._id,
      gatewayPaymentId,
    });

    res.status(200).json({
      message: `${order.templateName} template unlocked!`,
      unlockedTemplates: result.unlockedTemplates,
    });
  } catch (error) {
    console.error('Verify Template Payment Error:', error);
    res.status(500).json({ message: error.message });
  }
};

// --- RAZORPAY WEBHOOK (SERVER-TO-SERVER SAFETY NET) ---

// POST /api/subscriptions/webhook — Verified with RAZORPAY_WEBHOOK_SECRET
const handleRazorpayWebhook = async (req, res) => {
  try {
    const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET?.trim();
    if (!webhookSecret) {
      return res.status(500).json({ message: 'RAZORPAY_WEBHOOK_SECRET is not configured.' });
    }

    const signature = req.headers['x-razorpay-signature'];
    const rawPayload = Buffer.isBuffer(req.body) ? req.body : req.rawBody;

    if (!signature || !rawPayload) {
      return res.status(400).json({ message: 'Missing webhook signature or raw request body.' });
    }

    const expectedSig = crypto
      .createHmac('sha256', webhookSecret)
      .update(rawPayload)
      .digest('hex');

    if (!timingSafeEqualHex(expectedSig, signature)) {
      return res.status(400).json({ message: 'Invalid webhook signature.' });
    }

    const event = Buffer.isBuffer(req.body) ? JSON.parse(req.body.toString('utf8')) : req.body;
    const eventName = event?.event;
    const paymentEntity = event?.payload?.payment?.entity;
    const orderEntity = event?.payload?.order?.entity;
    const gatewayOrderId = paymentEntity?.order_id || orderEntity?.id;
    const gatewayPaymentId = paymentEntity?.id || '';

    if (!gatewayOrderId) {
      return res.status(200).json({ received: true, ignored: true });
    }

    const order = await Order.findOne({ gatewayOrderId });
    if (!order) {
      return res.status(200).json({ received: true, ignored: true });
    }

    if (eventName === 'payment.captured' || eventName === 'order.paid') {
      if (order.orderType === 'subscription') {
        await fulfillSubscriptionOrder({ orderId: order._id, gatewayPaymentId });
      } else if (order.orderType === 'template') {
        await fulfillTemplateOrder({ orderId: order._id, gatewayPaymentId });
      }
      return res.status(200).json({ received: true });
    }

    if (eventName === 'payment.failed' && order.status === 'created') {
      await Order.findOneAndUpdate(
        { _id: order._id, status: 'created' },
        { $set: { status: 'failed', gatewayPaymentId } }
      );
      return res.status(200).json({ received: true });
    }

    res.status(200).json({ received: true, ignored: true });
  } catch (error) {
    console.error('Razorpay Webhook Error:', error);
    res.status(500).json({ message: error.message });
  }
};

// --- ROOT ADMIN MANAGEMENT (PLANS, TEMPLATES & ORDERS) ---

const getAllPlansAdmin = async (req, res) => {
  try {
    await ensureDefaultsSeeded();
    const plans = await Plan.find().sort({ sortOrder: 1, createdAt: 1 });
    res.status(200).json(plans);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

const createPlan = async (req, res) => {
  try {
    const plan = await Plan.create(req.body);
    res.status(201).json(plan);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

const updatePlan = async (req, res) => {
  try {
    const updated = await Plan.findByIdAndUpdate(req.params.id, req.body, {
      returnDocument: 'after',
      runValidators: true,
    });
    if (!updated) return res.status(404).json({ message: 'Plan not found' });
    res.status(200).json(updated);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

const deletePlan = async (req, res) => {
  try {
    await Plan.findByIdAndDelete(req.params.id);
    res.status(200).json({ message: 'Plan deleted' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

const getAllTemplatesAdmin = async (req, res) => {
  try {
    await ensureDefaultsSeeded();
    const templates = await TemplateItem.find().sort({ price: 1, createdAt: 1 });
    res.status(200).json(templates);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

const createTemplateItem = async (req, res) => {
  try {
    const item = await TemplateItem.create(req.body);
    res.status(201).json(item);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

const updateTemplateItem = async (req, res) => {
  try {
    const updated = await TemplateItem.findByIdAndUpdate(req.params.id, req.body, {
      returnDocument: 'after',
      runValidators: true,
    });
    if (!updated) return res.status(404).json({ message: 'Template not found' });
    res.status(200).json(updated);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

const deleteTemplateItem = async (req, res) => {
  try {
    await TemplateItem.findByIdAndDelete(req.params.id);
    res.status(200).json({ message: 'Template deleted' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

const getAllOrdersAdmin = async (req, res) => {
  try {
    const orders = await Order.find().sort({ createdAt: -1 }).limit(100);
    res.status(200).json(orders);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

module.exports = {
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
};