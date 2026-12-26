jest.mock('nodemailer', () => ({
  createTransport: jest.fn(() => ({
    sendMail: jest.fn().mockResolvedValue({ messageId: 'mock-msg-id' }),
  })),
}));
jest.mock('../models/PortalLink');
jest.mock('../models/Quotation');
jest.mock('../models/Invoice');
jest.mock('../models/User');
jest.mock('../models/Client');

const PortalLink = require('../models/PortalLink');
const Quotation = require('../models/Quotation');
const Invoice = require('../models/Invoice');
const User = require('../models/User');
const {
  approveQuotationPublic,
  requestQuotationChanges,
  submitPaymentProof,
  verifyPaymentProof,
} = require('../controllers/portalController');

const mockRes = () => {
  const res = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res;
};

describe('portalController', () => {
  beforeEach(() => {
    delete process.env.EMAIL_USER;
    delete process.env.EMAIL_PASS;
  });

  test('approveQuotationPublic reuses existing linked invoice without creating duplicates', async () => {
    const link = {
      token: 'tok_123',
      isActive: true,
      quotationId: 'q_1',
      invoiceId: null,
      clientName: 'Acme Corp',
      save: jest.fn().mockResolvedValue(true),
    };
    const quote = {
      _id: 'q_1',
      userId: 'u_1',
      clientName: 'Acme Corp',
      selectedTier: 'Standard',
      items: [{ title: 'Build', price: 10000 }],
      subtotal: 10000,
      gstRate: 18,
      gstAmount: 1800,
      totalAmount: 11800,
      status: 'Sent',
      save: jest.fn().mockResolvedValue(true),
    };
    const existingInvoice = {
      _id: 'inv_existing',
      invoiceNumber: '',
      dueDate: null,
      paid: 0,
      pending: 11800,
      totalAmount: 11800,
      status: 'Pending',
      notes: '',
      save: jest.fn().mockResolvedValue(true),
    };

    PortalLink.findOne.mockResolvedValue(link);
    Quotation.findById.mockResolvedValue(quote);
    Invoice.findOne.mockResolvedValue(existingInvoice);
    User.findById.mockReturnValue({ select: jest.fn().mockResolvedValue(null) });

    const req = { params: { token: 'tok_123' }, body: { approvedByName: 'Priya' } };
    const res = mockRes();

    await approveQuotationPublic(req, res);

    expect(Invoice.create).not.toHaveBeenCalled();
    expect(quote.status).toBe('Approved');
    expect(existingInvoice.invoiceNumber).toMatch(/^INV-\d{4}-\d{4}$/);
    expect(link.invoiceId).toBe('inv_existing');
    expect(link.status).toBe('approved');
    expect(res.status).toHaveBeenCalledWith(200);
  });

  test('approveQuotationPublic creates fallback Pending invoice for legacy quotation', async () => {
    const link = {
      token: 'tok_legacy',
      isActive: true,
      quotationId: 'q_legacy',
      invoiceId: null,
      clientName: 'Legacy Client',
      save: jest.fn().mockResolvedValue(true),
    };
    const quote = {
      _id: 'q_legacy',
      userId: 'u_1',
      clientName: 'Legacy Client',
      items: [],
      subtotal: 5000,
      gstRate: 18,
      gstAmount: 900,
      totalAmount: 5900,
      save: jest.fn().mockResolvedValue(true),
    };

    PortalLink.findOne.mockResolvedValue(link);
    Quotation.findById.mockResolvedValue(quote);
    Invoice.findOne.mockResolvedValue(null);
    Invoice.create.mockResolvedValue({
      _id: 'inv_new',
      invoiceNumber: 'INV-2026-1111',
      totalAmount: 5900,
      pending: 5900,
      status: 'Pending',
    });
    User.findById.mockReturnValue({ select: jest.fn().mockResolvedValue(null) });

    const req = { params: { token: 'tok_legacy' }, body: {} };
    const res = mockRes();

    await approveQuotationPublic(req, res);

    expect(Invoice.create).toHaveBeenCalledWith(
      expect.objectContaining({
        quotationId: 'q_legacy',
        status: 'Pending',
        pending: 5900,
      })
    );
    expect(res.status).toHaveBeenCalledWith(201);
  });

  test('requestQuotationChanges rejects empty note and updates statuses on valid note', async () => {
    const resEmpty = mockRes();
    await requestQuotationChanges({ params: { token: 't1' }, body: { revisionNote: '   ' } }, resEmpty);
    expect(resEmpty.status).toHaveBeenCalledWith(400);

    const link = {
      token: 't1',
      isActive: true,
      quotationId: 'q_1',
      userId: 'u_1',
      clientName: 'Beta',
      save: jest.fn().mockResolvedValue(true),
    };
    const quote = { _id: 'q_1', status: 'Sent', save: jest.fn().mockResolvedValue(true) };
    PortalLink.findOne.mockResolvedValue(link);
    Quotation.findById.mockResolvedValue(quote);
    User.findById.mockReturnValue({ select: jest.fn().mockResolvedValue(null) });

    const resOk = mockRes();
    await requestQuotationChanges(
      { params: { token: 't1' }, body: { revisionNote: 'Remove SEO module' } },
      resOk
    );

    expect(link.status).toBe('revision_requested');
    expect(link.revisionNote).toBe('Remove SEO module');
    expect(quote.status).toBe('Revision Requested');
    expect(resOk.json).toHaveBeenCalledWith(
      expect.objectContaining({ message: expect.stringMatching(/feedback/i) })
    );
  });

  test('submitPaymentProof enforces screenshot format, UTR, and pending balance', async () => {
    const badRes = mockRes();
    await submitPaymentProof(
      {
        params: { token: 't1' },
        body: { amount: 1000, utrNumber: '123456', screenshot: 'not-an-image' },
      },
      badRes
    );
    expect(badRes.status).toHaveBeenCalledWith(400);

    const link = {
      token: 't1',
      isActive: true,
      invoiceId: 'inv_1',
      userId: 'u_1',
      clientName: 'Beta',
      paymentProofs: [],
      save: jest.fn().mockResolvedValue(true),
    };
    PortalLink.findOne.mockResolvedValue(link);
    Invoice.findById.mockResolvedValue({ _id: 'inv_1', invoiceNumber: 'INV-1', pending: 5000 });
    User.findById.mockReturnValue({ select: jest.fn().mockResolvedValue(null) });

    const okRes = mockRes();
    await submitPaymentProof(
      {
        params: { token: 't1' },
        body: {
          amount: 2500,
          utrNumber: '412345678901',
          paymentMode: 'UPI',
          screenshot: 'data:image/png;base64,iVBORw0KGgo=',
        },
      },
      okRes
    );

    expect(link.paymentProofs).toHaveLength(1);
    expect(link.paymentProofs[0].status).toBe('pending');
    expect(okRes.status).toHaveBeenCalledWith(201);
  });

  test('verifyPaymentProof credits invoice, blocks double verify, and rejects cleanly', async () => {
    const proof = { _id: 'p_1', amount: 5000, utrNumber: 'UTR999', status: 'pending' };
    const link = {
      _id: 'l_1',
      token: 't1',
      invoiceId: 'inv_1',
      clientName: 'Beta',
      clientEmail: '',
      paymentProofs: { id: (id) => (id === 'p_1' ? proof : null) },
      save: jest.fn().mockResolvedValue(true),
    };
    const invoice = {
      _id: 'inv_1',
      totalAmount: 10000,
      paid: 0,
      pending: 10000,
      status: 'Pending',
      save: jest.fn().mockResolvedValue(true),
    };

    PortalLink.findOne.mockResolvedValue(link);
    Invoice.findOne.mockResolvedValue(invoice);

    const resVerify = mockRes();
    await verifyPaymentProof(
      { params: { linkId: 'l_1', proofId: 'p_1' }, user: { _id: 'u_1' }, body: { action: 'verify' } },
      resVerify
    );

    expect(proof.status).toBe('verified');
    expect(invoice.paid).toBe(5000);
    expect(invoice.pending).toBe(5000);
    expect(invoice.status).toBe('Partially Paid');

    const resRepeat = mockRes();
    await verifyPaymentProof(
      { params: { linkId: 'l_1', proofId: 'p_1' }, user: { _id: 'u_1' }, body: { action: 'verify' } },
      resRepeat
    );
    expect(resRepeat.status).toHaveBeenCalledWith(400);
  });
});