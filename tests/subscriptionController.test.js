const crypto = require('crypto');

jest.mock('nodemailer', () => ({
  createTransport: jest.fn(() => ({
    sendMail: jest.fn().mockResolvedValue({ messageId: 'mock-msg-id' }),
  })),
}));
jest.mock('../models/Plan');
jest.mock('../models/TemplateItem');
jest.mock('../models/Order');
jest.mock('../models/User');
jest.mock('../models/AuditLog');

const Plan = require('../models/Plan');
const Order = require('../models/Order');
const User = require('../models/User');
const AuditLog = require('../models/AuditLog');
const {
  createSubscriptionOrder,
  verifySubscriptionPayment,
  verifyTemplatePayment,
  handleRazorpayWebhook,
} = require('../controllers/subscriptionController');

const mockRes = () => {
  const res = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res;
};

const signCheckout = (orderId, paymentId, secret) =>
  crypto.createHmac('sha256', secret).update(`${orderId}|${paymentId}`).digest('hex');

const signWebhook = (rawBuf, secret) =>
  crypto.createHmac('sha256', secret).update(rawBuf).digest('hex');

describe('subscriptionController', () => {
  const KEY_ID = 'rzp_test_demo123';
  const KEY_SECRET = 'secret_test_abc';
  const WH_SECRET = 'whsec_test_xyz';

  beforeEach(() => {
    process.env.RAZORPAY_KEY_ID = KEY_ID;
    process.env.RAZORPAY_KEY_SECRET = KEY_SECRET;
    process.env.RAZORPAY_WEBHOOK_SECRET = WH_SECRET;
    delete process.env.EMAIL_USER;
    delete process.env.EMAIL_PASS;
    AuditLog.create.mockResolvedValue({});
  });

  test('createSubscriptionOrder creates official Razorpay order when keys are configured', async () => {
    Plan.findById.mockResolvedValue({
      _id: 'plan_pro',
      name: 'Pro Agency',
      isActive: true,
      billingType: 'recurring',
      monthlyPrice: 999,
      yearlyPrice: 9999,
    });
    Order.create.mockResolvedValue({ _id: 'ord_db_1' });
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ id: 'order_rzp_123' }),
    });

    const req = {
      body: {
        planId: 'plan_pro',
        billingCycle: 'monthly',
        customerName: 'Karthik',
        customerEmail: 'karthik@example.com',
      },
    };
    const res = mockRes();

    await createSubscriptionOrder(req, res);

    expect(res.status).toHaveBeenCalledWith(201);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        gatewayOrderId: 'order_rzp_123',
        mode: 'razorpay',
        keyId: KEY_ID,
        amountPaise: 99900,
      })
    );
  });

  test('createSubscriptionOrder returns 500 instead of falling back to sandbox when Razorpay fails', async () => {
    Plan.findById.mockResolvedValue({
      _id: 'plan_pro',
      name: 'Pro Agency',
      isActive: true,
      billingType: 'recurring',
      monthlyPrice: 999,
    });
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 401,
      json: async () => ({ error: { description: 'Authentication failed' } }),
    });

    const req = {
      body: {
        planId: 'plan_pro',
        billingCycle: 'monthly',
        customerName: 'Karthik',
        customerEmail: 'karthik@example.com',
      },
    };
    const res = mockRes();

    await createSubscriptionOrder(req, res);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(Order.create).not.toHaveBeenCalled();
  });

  test('verifySubscriptionPayment blocks sandbox orders while Razorpay keys are active', async () => {
    Order.findOne.mockResolvedValue({
      _id: 'ord_1',
      amount: 999,
      status: 'created',
      gatewayOrderId: 'order_sandbox_123',
    });

    const res = mockRes();
    await verifySubscriptionPayment({ body: { gatewayOrderId: 'order_sandbox_123' } }, res);

    expect(res.status).toHaveBeenCalledWith(400);
  });

  test('verifySubscriptionPayment rejects invalid HMAC signature and marks order failed', async () => {
    const order = {
      _id: 'ord_1',
      amount: 999,
      status: 'created',
      gatewayOrderId: 'order_rzp_123',
      save: jest.fn().mockResolvedValue(true),
    };
    Order.findOne.mockResolvedValue(order);

    const res = mockRes();
    await verifySubscriptionPayment(
      {
        body: {
          gatewayOrderId: 'order_rzp_123',
          gatewayPaymentId: 'pay_rzp_456',
          razorpaySignature: 'deadbeefinvalid',
        },
      },
      res
    );

    expect(res.status).toHaveBeenCalledWith(400);
    expect(order.status).toBe('failed');
    expect(order.save).toHaveBeenCalled();
  });

  test('verifySubscriptionPayment provisions new tenant on valid signature', async () => {
    const order = {
      _id: 'ord_1',
      amount: 999,
      status: 'created',
      gatewayOrderId: 'order_rzp_123',
      customerName: 'Karthik',
      customerEmail: 'karthik@example.com',
      companyName: 'PixelCraft',
      planName: 'Pro Agency',
      billingCycle: 'monthly',
      planId: { _id: 'plan_pro' },
      save: jest.fn().mockResolvedValue(true),
    };
    const sig = signCheckout('order_rzp_123', 'pay_rzp_456', KEY_SECRET);

    Order.findOne.mockResolvedValue(order);
    Order.findOneAndUpdate.mockReturnValueOnce({
      populate: jest.fn().mockResolvedValue(order),
    });
    User.findOne.mockResolvedValue(null);
    User.create.mockResolvedValue({ _id: 'u_new', email: 'karthik@example.com' });

    const res = mockRes();
    await verifySubscriptionPayment(
      {
        body: {
          gatewayOrderId: 'order_rzp_123',
          gatewayPaymentId: 'pay_rzp_456',
          razorpaySignature: sig,
        },
      },
      res
    );

    expect(User.create).toHaveBeenCalledWith(
      expect.objectContaining({
        role: 'business_admin',
        mustChangePassword: true,
        plan: 'Pro Agency',
      })
    );
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ isNewAccount: true, sandboxTempPassword: null })
    );
  });

  test('verifyTemplatePayment blocks verifying another user template order (403)', async () => {
    Order.findOne.mockResolvedValue({
      _id: 'tpl_ord_1',
      userId: 'other_user',
      status: 'created',
      amount: 149,
      gatewayOrderId: 'order_tpl_999',
    });

    const res = mockRes();
    await verifyTemplatePayment(
      { user: { _id: 'attacker_user' }, body: { gatewayOrderId: 'order_tpl_999' } },
      res
    );

    expect(res.status).toHaveBeenCalledWith(403);
  });

  test('handleRazorpayWebhook rejects tampered signature and handles payment.captured', async () => {
    const rawBody = Buffer.from(
      JSON.stringify({
        event: 'payment.captured',
        payload: { payment: { entity: { id: 'pay_wh_1', order_id: 'order_rzp_wh' } } },
      })
    );

    const badRes = mockRes();
    await handleRazorpayWebhook(
      { headers: { 'x-razorpay-signature': 'wrong' }, rawBody },
      badRes
    );
    expect(badRes.status).toHaveBeenCalledWith(400);

    const order = {
      _id: 'ord_wh_1',
      orderType: 'subscription',
      status: 'created',
      customerName: 'Ananya',
      customerEmail: 'ananya@example.com',
      planName: 'Starter Freelancer',
      billingCycle: 'monthly',
      amount: 499,
      save: jest.fn().mockResolvedValue(true),
    };
    Order.findOne.mockResolvedValue(order);
    Order.findOneAndUpdate.mockReturnValueOnce({
      populate: jest.fn().mockResolvedValue(order),
    });
    User.findOne.mockResolvedValue({ _id: 'u_1', save: jest.fn().mockResolvedValue(true) });

    const okRes = mockRes();
    await handleRazorpayWebhook(
      {
        headers: { 'x-razorpay-signature': signWebhook(rawBody, WH_SECRET) },
        rawBody,
        body: JSON.parse(rawBody.toString('utf8')),
      },
      okRes
    );

    expect(okRes.status).toHaveBeenCalledWith(200);
    expect(okRes.json).toHaveBeenCalledWith({ received: true });
  });
});