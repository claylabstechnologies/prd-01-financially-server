const crypto = require('crypto');
const nodemailer = require('nodemailer');
const PortalLink = require('../models/PortalLink');
const Quotation = require('../models/Quotation');
const Invoice = require('../models/Invoice');
const User = require('../models/User');
const Client = require('../models/Client');

const MAX_SCREENSHOT_CHARS = 4.6 * 1024 * 1024; // ~3.4 MB binary image
const IMAGE_DATA_URL_REGEX = /^data:image\/(png|jpeg|jpg|webp);base64,/i;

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
      from: `"Financialy Portal" <${process.env.EMAIL_USER}>`,
      ...mailOptions,
    });
    return true;
  } catch (err) {
    console.warn('Portal email skipped:', err.message);
    return false;
  }
};

const buildPortalUrl = (token) => {
  const base = (process.env.CLIENT_URL || 'http://localhost:5173').replace(/\/+$/, '');
  return `${base}/portal/${token}`;
};

const sanitizeCompanySnapshot = (input = {}, owner = null) => ({
  companyName: input.companyName || owner?.companyName || 'Financialy Agency',
  email: input.email || owner?.email || '',
  phone: input.phone || '',
  address: input.address || '',
  gstin: input.gstin || '',
  upiId: input.upiId || '',
  logo: input.logo || '',
});

const sanitizeDocForClient = (docObj, docType) => {
  if (!docObj) return null;
  const plain = docObj.toObject ? docObj.toObject() : { ...docObj };
  delete plain.userId;
  delete plain.__v;
  if (docType === 'invoice') {
    return {
      _id: plain._id,
      invoiceNumber: plain.invoiceNumber || 'INV-001',
      clientName: plain.clientName,
      dueDate: plain.dueDate,
      items: plain.items || [],
      subtotal: Number(plain.subtotal || 0),
      gstRate: Number(plain.gstRate ?? 18),
      gstAmount: Number(plain.gstAmount || 0),
      totalAmount: Number(plain.totalAmount || 0),
      paid: Number(plain.paid || 0),
      pending: Number(plain.pending || 0),
      status: plain.status || 'Pending',
      notes: plain.notes || '',
      createdAt: plain.createdAt,
    };
  }
  return {
    _id: plain._id,
    clientName: plain.clientName,
    selectedTier: plain.selectedTier || '',
    timeline: plain.timeline || '',
    projectScope: plain.projectScope || '',
    techStack: plain.techStack || [],
    items: plain.items || [],
    subtotal: Number(plain.subtotal || 0),
    gstRate: Number(plain.gstRate ?? 18),
    gstAmount: Number(plain.gstAmount || 0),
    totalAmount: Number(plain.totalAmount || 0),
    milestones: plain.milestones || [],
    terms: plain.terms || [],
    status: plain.status || 'Saved',
    createdAt: plain.createdAt,
  };
};

// ==========================================
// PROTECTED ROUTES (BUSINESS ADMIN)
// ==========================================

// @desc    Generate or retrieve shareable portal link for a Quotation or Invoice
// @route   POST /api/portal/generate
// @access  Private
const generatePortalLink = async (req, res) => {
  try {
    const { docType, docId, clientEmail = '', companySettings = {} } = req.body;
    if (!['quotation', 'invoice'].includes(docType) || !docId) {
      return res.status(400).json({ message: 'Valid docType (quotation/invoice) and docId are required.' });
    }

    const Model = docType === 'quotation' ? Quotation : Invoice;
    const record = await Model.findOne({ _id: docId, userId: req.user._id });
    if (!record) {
      return res.status(404).json({ message: `${docType} not found in your workspace.` });
    }

    const owner = await User.findById(req.user._id).select('companyName email name');

    // Auto-lookup client email from Client collection if not passed explicitly
    const clientDoc = record.clientName
      ? await Client.findOne({ name: record.clientName, userId: req.user._id }).select('email')
      : null;
    const resolvedEmail = (clientEmail || clientDoc?.email || '').trim().toLowerCase();

    const query =
      docType === 'quotation'
        ? { userId: req.user._id, quotationId: record._id }
        : { userId: req.user._id, invoiceId: record._id };

    let link = await PortalLink.findOne(query);
    if (link) {
      link.companySnapshot = sanitizeCompanySnapshot(
        Object.keys(companySettings || {}).length ? companySettings : link.companySnapshot,
        owner
      );
      if (clientEmail.trim()) {
        link.clientEmail = clientEmail.trim().toLowerCase();
      } else if (!link.clientEmail && resolvedEmail) {
        link.clientEmail = resolvedEmail;
      }
      link.isActive = true;
      await link.save();
    } else {
      const token = crypto.randomBytes(24).toString('hex');
      link = await PortalLink.create({
        token,
        userId: req.user._id,
        docType,
        quotationId: docType === 'quotation' ? record._id : null,
        invoiceId: docType === 'invoice' ? record._id : null,
        clientName: record.clientName || 'Client',
        clientEmail: resolvedEmail,
        companySnapshot: sanitizeCompanySnapshot(companySettings, owner),
      });
    }

    res.status(200).json({
      link,
      portalUrl: buildPortalUrl(link.token),
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Get all portal links for the logged-in Business Admin
// @route   GET /api/portal/links
// @access  Private
const getMyPortalLinks = async (req, res) => {
  try {
    const links = await PortalLink.find({ userId: req.user._id }).sort({ updatedAt: -1 });
    const withUrls = links.map((l) => ({
      ...l.toObject(),
      portalUrl: buildPortalUrl(l.token),
    }));
    res.json(withUrls);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Send shareable interactive portal link to client via email
// @route   POST /api/portal/links/:linkId/send-email
// @access  Private
const sendPortalLinkEmail = async (req, res) => {
  try {
    const { recipientEmail } = req.body;
    const link = await PortalLink.findOne({ _id: req.params.linkId, userId: req.user._id });
    if (!link) return res.status(404).json({ message: 'Portal link not found.' });

    const toEmail = (recipientEmail || link.clientEmail || '').trim().toLowerCase();
    if (!toEmail) {
      return res.status(400).json({ message: 'Please provide the client email address.' });
    }

    const portalUrl = buildPortalUrl(link.token);
    const agencyName = link.companySnapshot?.companyName || 'Financialy Agency';
    const isQuote = link.docType === 'quotation' && !link.invoiceId;

    const sent = await sendEmailSafe({
      to: toEmail,
      subject: isQuote
        ? `Proposal from ${agencyName} — Review & Approve Online`
        : `Invoice from ${agencyName} — View & Pay via UPI`,
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 580px; margin: auto; padding: 24px; border: 1px solid #e5e7eb; border-radius: 12px;">
          <h2 style="color: #0f172a; margin-top: 0;">${agencyName}</h2>
          <p style="color: #334155;">Hi <strong>${link.clientName}</strong>,</p>
          <p style="color: #475569; line-height: 1.6;">
            ${
              isQuote
                ? 'Your interactive project quotation is ready. You can review the deliverables, request changes, or approve it online with one click.'
                : 'Your invoice is ready to view online. Scan the pre-filled UPI QR code and upload your payment screenshot directly on the portal.'
            }
          </p>
          <div style="margin: 24px 0;">
            <a href="${portalUrl}" style="display: inline-block; padding: 12px 24px; background: #2563eb; color: #ffffff; text-decoration: none; font-weight: bold; border-radius: 8px;">
              ${isQuote ? 'Review & Approve Proposal' : 'View Invoice & Pay Online'}
            </a>
          </div>
          <p style="font-size: 12px; color: #64748b;">Or copy this link: ${portalUrl}</p>
        </div>
      `,
    });

    if (!sent) {
      return res.status(500).json({
        message: 'Email SMTP not configured or failed. Please copy the portal link manually.',
      });
    }

    link.clientEmail = toEmail;
    await link.save();
    res.json({ message: `Interactive portal link sent to ${toEmail}!` });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Approve or reject a client-uploaded payment screenshot proof
// @route   POST /api/portal/links/:linkId/proofs/:proofId/verify
// @access  Private
const verifyPaymentProof = async (req, res) => {
  try {
    const { action, rejectionReason = '' } = req.body; // 'verify' | 'reject'
    if (!['verify', 'reject'].includes(action)) {
      return res.status(400).json({ message: 'Action must be "verify" or "reject".' });
    }

    const link = await PortalLink.findOne({ _id: req.params.linkId, userId: req.user._id });
    if (!link) return res.status(404).json({ message: 'Portal link not found.' });

    const proof = link.paymentProofs.id(req.params.proofId);
    if (!proof) return res.status(404).json({ message: 'Payment proof not found.' });
    if (proof.status !== 'pending') {
      return res.status(400).json({ message: `This proof is already ${proof.status}.` });
    }

    const invoice = link.invoiceId
      ? await Invoice.findOne({ _id: link.invoiceId, userId: req.user._id })
      : null;

    if (action === 'verify') {
      proof.status = 'verified';
      proof.verifiedAt = new Date();
      proof.rejectionReason = '';

      if (invoice) {
        const newPaid = Number(invoice.paid || 0) + Number(proof.amount || 0);
        const newPending = Math.max(0, Number(invoice.totalAmount || 0) - newPaid);
        invoice.paid = newPaid;
        invoice.pending = newPending;
        invoice.status = newPending <= 0 ? 'Paid' : 'Partially Paid';
        await invoice.save();
      }

      await link.save();

      if (link.clientEmail) {
        sendEmailSafe({
          to: link.clientEmail,
          subject: `Payment Verified — ${invoice?.invoiceNumber || link.clientName}`,
          html: `
            <div style="font-family: Arial, sans-serif; padding: 20px; border: 1px solid #d1fae5; border-radius: 10px;">
              <h3 style="color: #059669; margin-top: 0;">Payment Confirmed!</h3>
              <p>Hi ${link.clientName}, we have verified your payment of <strong>₹${Number(proof.amount).toLocaleString('en-IN')}</strong> (Ref: ${proof.utrNumber}).</p>
              ${invoice ? `<p>Remaining Balance: <strong>₹${Number(invoice.pending).toLocaleString('en-IN')}</strong></p>` : ''}
              <p><a href="${buildPortalUrl(link.token)}">View Updated Invoice</a></p>
            </div>
          `,
        });
      }

      return res.json({
        message: `Verified ₹${Number(proof.amount).toLocaleString('en-IN')} and updated invoice ledger!`,
        link,
        invoice,
      });
    }

    // Reject path
    proof.status = 'rejected';
    proof.verifiedAt = new Date();
    proof.rejectionReason = rejectionReason.trim() || 'Unable to confirm transaction reference.';
    await link.save();

    if (link.clientEmail) {
      sendEmailSafe({
        to: link.clientEmail,
        subject: `Action Needed: Payment Proof Rejected — ${invoice?.invoiceNumber || link.clientName}`,
        html: `
          <div style="font-family: Arial, sans-serif; padding: 20px; border: 1px solid #fee2e2; border-radius: 10px;">
            <h3 style="color: #dc2626; margin-top: 0;">Payment Proof Could Not Be Verified</h3>
            <p>Hi ${link.clientName}, your proof for ₹${Number(proof.amount).toLocaleString('en-IN')} (Ref: ${proof.utrNumber}) was marked rejected.</p>
            <p><strong>Reason:</strong> ${proof.rejectionReason}</p>
            <p><a href="${buildPortalUrl(link.token)}">Re-upload Payment Screenshot</a></p>
          </div>
        `,
      });
    }

    res.json({ message: 'Payment proof rejected.', link });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Toggle portal link active / revoked
// @route   POST /api/portal/links/:linkId/toggle
// @access  Private
const togglePortalLink = async (req, res) => {
  try {
    const link = await PortalLink.findOne({ _id: req.params.linkId, userId: req.user._id });
    if (!link) return res.status(404).json({ message: 'Portal link not found.' });
    link.isActive = !link.isActive;
    link.status = link.isActive ? (link.approvedAt ? 'approved' : 'active') : 'revoked';
    await link.save();
    res.json(link);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// ==========================================
// PUBLIC ROUTES (CLIENT VIA TOKEN)
// ==========================================

// @desc    Load interactive proposal or invoice via token
// @route   GET /api/portal/public/:token
// @access  Public
const getPublicPortalData = async (req, res) => {
  try {
    const link = await PortalLink.findOne({ token: req.params.token });
    if (!link || !link.isActive || link.status === 'revoked') {
      return res.status(404).json({ message: 'This client portal link is invalid or has expired.' });
    }

    link.viewCount += 1;
    link.lastViewedAt = new Date();
    await link.save();

    const quotation = link.quotationId ? await Quotation.findById(link.quotationId) : null;
    const invoice = link.invoiceId ? await Invoice.findById(link.invoiceId) : null;

    res.json({
      token: link.token,
      docType: invoice ? 'invoice' : link.docType,
      originalDocType: link.docType,
      status: link.status,
      approvedAt: link.approvedAt,
      approvedByName: link.approvedByName,
      revisionNote: link.revisionNote,
      clientName: link.clientName,
      companySettings: link.companySnapshot,
      quotation: sanitizeDocForClient(quotation, 'quotation'),
      invoice: sanitizeDocForClient(invoice, 'invoice'),
      paymentProofs: link.paymentProofs.map((p) => ({
        _id: p._id,
        amount: p.amount,
        utrNumber: p.utrNumber,
        paymentMode: p.paymentMode,
        note: p.note,
        status: p.status,
        rejectionReason: p.rejectionReason,
        submittedAt: p.submittedAt,
        verifiedAt: p.verifiedAt,
        screenshot: p.screenshot,
      })),
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Client approves quotation -> reuses existing linked Invoice (or creates fallback)
// @route   POST /api/portal/public/:token/approve
// @access  Public
const approveQuotationPublic = async (req, res) => {
  try {
    const { approvedByName = '', approvalNote = '' } = req.body;
    const link = await PortalLink.findOne({ token: req.params.token });
    if (!link || !link.isActive) {
      return res.status(404).json({ message: 'Portal link is invalid or inactive.' });
    }
    if (!link.quotationId) {
      return res.status(400).json({ message: 'No quotation attached to this link.' });
    }

    if (link.invoiceId) {
      const existingInv = await Invoice.findById(link.invoiceId);
      if (existingInv) {
        return res.json({
          message: 'Quotation already approved.',
          invoice: sanitizeDocForClient(existingInv, 'invoice'),
        });
      }
    }

    const quote = await Quotation.findById(link.quotationId);
    if (!quote) return res.status(404).json({ message: 'Quotation not found.' });

    // 1. Mark Quotation Approved
    quote.status = 'Approved';
    await quote.save();

    // 2. Reuse existing linked Invoice created by quotationController.createQuotation
    let linkedInvoice = await Invoice.findOne({
      quotationId: quote._id,
      userId: quote.userId,
    });
    const reusedExisting = Boolean(linkedInvoice);

    if (linkedInvoice) {
      const newTotal = Number(quote.totalAmount || 0);
      const alreadyPaid = Number(linkedInvoice.paid || 0);
      const newPending = Math.max(0, newTotal - alreadyPaid);

      if (!linkedInvoice.invoiceNumber) {
        linkedInvoice.invoiceNumber = `INV-${new Date().getFullYear()}-${crypto.randomInt(1000, 9999)}`;
      }
      if (!linkedInvoice.dueDate) {
        const dueDate = new Date();
        dueDate.setDate(dueDate.getDate() + 15);
        linkedInvoice.dueDate = dueDate;
      }

      linkedInvoice.clientName = quote.clientName;
      linkedInvoice.items = quote.items || [];
      linkedInvoice.subtotal = Number(quote.subtotal || 0);
      linkedInvoice.gstRate = Number(quote.gstRate ?? 18);
      linkedInvoice.gstAmount = Number(quote.gstAmount || 0);
      linkedInvoice.totalAmount = newTotal;
      linkedInvoice.pending = newPending;
      linkedInvoice.status =
        newPending === 0 && newTotal > 0
          ? 'Paid'
          : alreadyPaid > 0
          ? 'Partially Paid'
          : 'Pending';

      if (!linkedInvoice.notes) {
        linkedInvoice.notes = `Approved online from ${quote.selectedTier || 'Standard'} quotation.`;
      }
      await linkedInvoice.save();
    } else {
      // Fallback for older quotations saved without a linked Invoice
      const dueDate = new Date();
      dueDate.setDate(dueDate.getDate() + 15);
      const invNum = `INV-${new Date().getFullYear()}-${crypto.randomInt(1000, 9999)}`;

      linkedInvoice = await Invoice.create({
        userId: quote.userId,
        quotationId: quote._id,
        invoiceNumber: invNum,
        clientName: quote.clientName,
        dueDate,
        items: quote.items || [],
        subtotal: Number(quote.subtotal || 0),
        gstRate: Number(quote.gstRate ?? 18),
        gstAmount: Number(quote.gstAmount || 0),
        totalAmount: Number(quote.totalAmount || 0),
        paid: 0,
        pending: Number(quote.totalAmount || 0),
        status: 'Pending',
        emailSent: false,
        notes: `Auto-generated from approved ${quote.selectedTier || 'Standard'} quotation.`,
      });
    }

    // 3. Upgrade the same portal link so the client can pay immediately
    link.invoiceId = linkedInvoice._id;
    link.status = 'approved';
    link.approvedByName = approvedByName.trim() || link.clientName;
    link.approvalNote = approvalNote.trim();
    link.approvedAt = new Date();
    await link.save();

    // 4. Notify Business Admin
    const owner = await User.findById(quote.userId).select('email name');
    if (owner?.email) {
      sendEmailSafe({
        to: owner.email,
        subject: `Quotation Approved! ${quote.clientName} → ${linkedInvoice.invoiceNumber}`,
        html: `
          <div style="font-family: Arial, sans-serif; padding: 20px; border: 1px solid #d1fae5; border-radius: 10px;">
            <h2 style="color: #059669; margin-top: 0;">Deal Closed on Financialy!</h2>
            <p><strong>${link.approvedByName}</strong> approved the quotation for <strong>${quote.clientName}</strong>.</p>
            <p><strong>Linked Invoice:</strong> ${linkedInvoice.invoiceNumber}</p>
            <p><strong>Total Amount:</strong> ₹${Number(linkedInvoice.totalAmount).toLocaleString('en-IN')}</p>
            ${link.approvalNote ? `<p><strong>Client Note:</strong> ${link.approvalNote}</p>` : ''}
          </div>
        `,
      });
    }

    res.status(reusedExisting ? 200 : 201).json({
      message: 'Quotation approved! Your invoice is now ready for payment.',
      invoice: sanitizeDocForClient(linkedInvoice, 'invoice'),
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Client requests revisions on a Quotation
// @route   POST /api/portal/public/:token/request-changes
// @access  Public
const requestQuotationChanges = async (req, res) => {
  try {
    const { revisionNote } = req.body;
    if (!revisionNote || !revisionNote.trim()) {
      return res.status(400).json({ message: 'Please describe the requested changes.' });
    }

    const link = await PortalLink.findOne({ token: req.params.token });
    if (!link || !link.isActive) {
      return res.status(404).json({ message: 'Portal link is invalid or inactive.' });
    }
    if (!link.quotationId) {
      return res.status(400).json({ message: 'Revision requests apply to quotations only.' });
    }

    link.status = 'revision_requested';
    link.revisionNote = revisionNote.trim();
    link.revisionRequestedAt = new Date();
    await link.save();

    const quote = await Quotation.findById(link.quotationId);
    if (quote) {
      quote.status = 'Revision Requested';
      await quote.save();
    }

    const owner = await User.findById(link.userId).select('email');
    if (owner?.email) {
      sendEmailSafe({
        to: owner.email,
        subject: `Revision Requested: ${link.clientName}`,
        html: `
          <div style="font-family: Arial, sans-serif; padding: 20px; border: 1px solid #fde68a; border-radius: 10px;">
            <h3 style="color: #b45309; margin-top: 0;">Client Requested Changes</h3>
            <p><strong>Client:</strong> ${link.clientName}</p>
            <p style="white-space: pre-wrap;">${link.revisionNote}</p>
          </div>
        `,
      });
    }

    res.json({ message: 'Your feedback has been sent to the team.' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Client submits mandatory payment screenshot proof
// @route   POST /api/portal/public/:token/submit-proof
// @access  Public
const submitPaymentProof = async (req, res) => {
  try {
    const { amount, utrNumber, paymentMode = 'UPI', screenshot, note = '' } = req.body;
    const numericAmount = Number(amount);

    if (!numericAmount || numericAmount <= 0) {
      return res.status(400).json({ message: 'Enter a valid payment amount.' });
    }
    if (!utrNumber || !utrNumber.trim()) {
      return res.status(400).json({ message: 'UTR / Transaction reference number is required.' });
    }
    if (!screenshot || !IMAGE_DATA_URL_REGEX.test(screenshot)) {
      return res.status(400).json({
        message: 'Mandatory payment screenshot proof (PNG, JPG, or WebP) is required.',
      });
    }
    if (screenshot.length > MAX_SCREENSHOT_CHARS) {
      return res.status(400).json({ message: 'Screenshot image is too large (max ~3 MB).' });
    }

    const link = await PortalLink.findOne({ token: req.params.token });
    if (!link || !link.isActive) {
      return res.status(404).json({ message: 'Portal link is invalid or inactive.' });
    }
    if (!link.invoiceId) {
      return res.status(400).json({ message: 'Approve the quotation first to generate an invoice.' });
    }

    const invoice = await Invoice.findById(link.invoiceId);
    if (!invoice) return res.status(404).json({ message: 'Invoice not found.' });
    if (Number(invoice.pending || 0) <= 0) {
      return res.status(400).json({ message: 'This invoice is already paid in full.' });
    }

    link.paymentProofs.push({
      amount: numericAmount,
      utrNumber: utrNumber.trim(),
      paymentMode,
      screenshot,
      note: note.trim(),
      status: 'pending',
    });
    await link.save();

    const owner = await User.findById(link.userId).select('email');
    if (owner?.email) {
      sendEmailSafe({
        to: owner.email,
        subject: `Payment Proof Uploaded: ${link.clientName} (₹${numericAmount.toLocaleString('en-IN')})`,
        html: `
          <div style="font-family: Arial, sans-serif; padding: 20px; border: 1px solid #dbeafe; border-radius: 10px;">
            <h3 style="color: #1d4ed8; margin-top: 0;">New Payment Proof Needs Verification</h3>
            <p><strong>Client:</strong> ${link.clientName}</p>
            <p><strong>Invoice:</strong> ${invoice.invoiceNumber}</p>
            <p><strong>Amount Claimed:</strong> ₹${numericAmount.toLocaleString('en-IN')}</p>
            <p><strong>UTR / Ref:</strong> ${utrNumber.trim()}</p>
            <p><strong>Mode:</strong> ${paymentMode}</p>
            <p>Open your Invoices page in Financialy to inspect the screenshot and credit the payment.</p>
          </div>
        `,
      });
    }

    res.status(201).json({
      message: 'Payment screenshot submitted! Waiting for agency verification.',
      paymentProofs: link.paymentProofs,
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

module.exports = {
  generatePortalLink,
  getMyPortalLinks,
  sendPortalLinkEmail,
  verifyPaymentProof,
  togglePortalLink,
  getPublicPortalData,
  approveQuotationPublic,
  requestQuotationChanges,
  submitPaymentProof,
};