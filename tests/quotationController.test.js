jest.mock('nodemailer', () => ({
  createTransport: jest.fn(() => ({
    sendMail: jest.fn().mockResolvedValue({ messageId: 'mock-msg-id' }),
  })),
}));
jest.mock('../models/Quotation');
jest.mock('../models/Invoice');
jest.mock('../models/CompanySettings');
jest.mock('../models/Client');

const Quotation = require('../models/Quotation');
const Invoice = require('../models/Invoice');
const Client = require('../models/Client');
const {
  createQuotation,
  updateQuotation,
  generateAIQuotation,
  sendQuotationEmail,
} = require('../controllers/quotationController');

const mockRes = () => {
  const res = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res;
};

describe('quotationController', () => {
  const reqUser = { _id: 'user_tenant_1' };

  test('createQuotation creates quotation and auto-generates linked Pending invoice', async () => {
    const req = {
      user: reqUser,
      body: {
        clientName: 'Acme Studio',
        items: [{ title: 'Website', price: 10000 }],
        subtotal: 10000,
        gstRate: 18,
        gstAmount: 1800,
        totalAmount: 11800,
      },
    };
    const res = mockRes();

    Quotation.create.mockResolvedValue({ _id: 'quote_1', ...req.body, userId: reqUser._id });
    Invoice.create.mockResolvedValue({ _id: 'inv_1' });

    await createQuotation(req, res);

    expect(Quotation.create).toHaveBeenCalledWith(
      expect.objectContaining({ clientName: 'Acme Studio', userId: 'user_tenant_1' })
    );
    expect(Invoice.create).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user_tenant_1',
        quotationId: 'quote_1',
        totalAmount: 11800,
        paid: 0,
        pending: 11800,
        status: 'Pending',
        emailSent: false,
      })
    );
    expect(res.status).toHaveBeenCalledWith(201);
  });

  test('updateQuotation syncs linked invoice to Partially Paid when partial payment exists', async () => {
    const req = {
      params: { id: 'quote_1' },
      user: reqUser,
      body: {
        clientName: 'Acme Studio',
        items: [{ title: 'Website + SEO', price: 20000 }],
        subtotal: 20000,
        gstRate: 18,
        gstAmount: 3600,
        totalAmount: 23600,
      },
    };
    const res = mockRes();
    const linkedInvoice = {
      paid: 10000,
      pending: 1800,
      totalAmount: 11800,
      status: 'Partially Paid',
      save: jest.fn().mockResolvedValue(true),
    };

    Quotation.findOneAndUpdate.mockResolvedValue({ _id: 'quote_1', ...req.body });
    Invoice.findOne.mockResolvedValue(linkedInvoice);

    await updateQuotation(req, res);

    expect(linkedInvoice.totalAmount).toBe(23600);
    expect(linkedInvoice.pending).toBe(13600);
    expect(linkedInvoice.status).toBe('Partially Paid');
    expect(linkedInvoice.save).toHaveBeenCalledTimes(1);
    expect(res.status).toHaveBeenCalledWith(200);
  });

  test('updateQuotation marks linked invoice Paid when total drops to or below paid amount', async () => {
    const req = {
      params: { id: 'quote_1' },
      user: reqUser,
      body: {
        clientName: 'Acme Studio',
        items: [],
        subtotal: 10000,
        gstRate: 0,
        gstAmount: 0,
        totalAmount: 10000,
      },
    };
    const res = mockRes();
    const linkedInvoice = {
      paid: 10000,
      pending: 5000,
      totalAmount: 15000,
      status: 'Partially Paid',
      save: jest.fn().mockResolvedValue(true),
    };

    Quotation.findOneAndUpdate.mockResolvedValue({ _id: 'quote_1', ...req.body });
    Invoice.findOne.mockResolvedValue(linkedInvoice);

    await updateQuotation(req, res);

    expect(linkedInvoice.pending).toBe(0);
    expect(linkedInvoice.status).toBe('Paid');
    expect(linkedInvoice.save).toHaveBeenCalled();
  });

  test('updateQuotation returns 404 when quotation is not found in tenant workspace', async () => {
    const req = { params: { id: 'missing' }, user: reqUser, body: { clientName: 'Ghost' } };
    const res = mockRes();

    Quotation.findOneAndUpdate.mockResolvedValue(null);

    await updateQuotation(req, res);

    expect(res.status).toHaveBeenCalledWith(404);
    expect(Invoice.findOne).not.toHaveBeenCalled();
  });

  test('generateAIQuotation returns 400 when requirement is missing', async () => {
    const req = { user: reqUser, body: { clientName: 'Acme' } };
    const res = mockRes();

    await generateAIQuotation(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
  });

  test('sendQuotationEmail returns 404 when client email is missing', async () => {
    const req = {
      user: reqUser,
      body: { clientName: 'NoEmail Client', totalAmount: 5000, pdfBase64: 'data:application/pdf;base64,AAA' },
    };
    const res = mockRes();

    Client.findOne.mockResolvedValue({ name: 'NoEmail Client', email: '' });

    await sendQuotationEmail(req, res);

    expect(res.status).toHaveBeenCalledWith(404);
  });
});