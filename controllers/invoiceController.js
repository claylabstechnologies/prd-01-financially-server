const Invoice = require('../models/Invoice');
const Client = require('../models/Client');
const CompanySettings = require('../models/CompanySettings');
const nodemailer = require('nodemailer');

const transporter = nodemailer.createTransport({
  service: 'gmail',
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS,
  },
});

const getInvoices = async (req, res) => {
  try {
    const invoices = await Invoice.find({ userId: req.user._id }).sort({ createdAt: -1 });
    res.status(200).json(invoices);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

const createInvoice = async (req, res) => {
  try {
    const totalAmount = Number(req.body.totalAmount) || 0;
    const paid = Number(req.body.paid) || 0;
    const pending = Math.max(0, totalAmount - paid);
    const status =
      pending === 0 && totalAmount > 0 ? 'Paid' : paid > 0 ? 'Partially Paid' : 'Pending';

    const invoice = await Invoice.create({
      ...req.body,
      userId: req.user._id,
      totalAmount,
      paid,
      pending,
      status,
    });
    res.status(201).json(invoice);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

const updateInvoice = async (req, res) => {
  try {
    const totalAmount = Number(req.body.totalAmount) || 0;
    const paid = Number(req.body.paid) || 0;
    const pending = Math.max(0, totalAmount - paid);
    const status =
      pending === 0 && totalAmount > 0 ? 'Paid' : paid > 0 ? 'Partially Paid' : 'Pending';

    const updated = await Invoice.findOneAndUpdate(
      { _id: req.params.id, userId: req.user._id },
      { ...req.body, totalAmount, paid, pending, status },
      { returnDocument: 'after', runValidators: true }
    );

    if (!updated) {
      return res.status(404).json({ message: 'Invoice not found' });
    }
    res.status(200).json(updated);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

const deleteInvoice = async (req, res) => {
  try {
    const deleted = await Invoice.findOneAndDelete({
      _id: req.params.id,
      userId: req.user._id,
    });
    if (!deleted) {
      return res.status(404).json({ message: 'Invoice not found' });
    }
    res.status(200).json({ message: 'Invoice deleted successfully' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

const updatePayment = async (req, res) => {
  try {
    const invoice = await Invoice.findOne({
      _id: req.params.id,
      userId: req.user._id,
    });
    if (!invoice) {
      return res.status(404).json({ message: 'Invoice not found' });
    }

    const payAmount = req.body.amount !== undefined ? Number(req.body.amount) : invoice.pending;
    if (isNaN(payAmount) || payAmount <= 0) {
      return res.status(400).json({ message: 'Invalid payment amount' });
    }

    if (!req.body.proofImage) {
      return res.status(400).json({ message: 'Payment proof screenshot is mandatory.' });
    }

    invoice.paid = Math.min(invoice.totalAmount, (invoice.paid || 0) + payAmount);
    invoice.pending = Math.max(0, invoice.totalAmount - invoice.paid);
    invoice.status = invoice.pending === 0 ? 'Paid' : 'Partially Paid';
    invoice.paymentHistory.push({
      amount: payAmount,
      mode: req.body.mode || 'UPI',
      proofImage: req.body.proofImage,
      note: req.body.note || '',
      date: new Date(),
    });

    const updated = await invoice.save();
    res.status(200).json(updated);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

const sendInvoicePDF = async (req, res) => {
  try {
    const { invoiceId, clientName, invoiceNumber, totalAmount, pending, dueDate, pdfBase64 } = req.body;

    const client = await Client.findOne({ name: clientName, userId: req.user._id });
    if (!client || !client.email) {
      return res.status(404).json({ message: 'Client email not found in DB' });
    }

    const settings = await CompanySettings.findOne({ userId: req.user._id });
    const companyName = settings?.companyName || 'Financialy Agency';
    const base64Data = pdfBase64.split('base64,')[1];

    await transporter.sendMail({
      from: process.env.EMAIL_USER,
      to: client.email,
      subject: `Invoice ${invoiceNumber || ''} from ${companyName} - ₹${Number(totalAmount).toLocaleString()}`,
      html: `
        <div style="font-family: sans-serif; padding: 20px; border: 1px solid #eee; border-radius: 8px;">
          <h2 style="color: #2563eb;">Invoice ${invoiceNumber || ''}</h2>
          <p>Hi ${clientName},</p>
          <p>Please find attached your invoice from <strong>${companyName}</strong>.</p>
          <ul>
            <li><strong>Total Amount:</strong> ₹${Number(totalAmount).toLocaleString()}</li>
            <li><strong>Pending Balance:</strong> ₹${Number(pending).toLocaleString()}</li>
            <li><strong>Due Date:</strong> ${dueDate ? new Date(dueDate).toLocaleDateString('en-IN') : 'Upon Receipt'}</li>
          </ul>
          ${settings?.upiId ? `<p><strong>UPI ID for quick payment:</strong> ${settings.upiId}</p>` : ''}
          <p style="margin-top: 20px; color: #555;">Thank you for your business!<br/><strong>${companyName}</strong></p>
        </div>
      `,
      attachments: [
        {
          filename: `Invoice_${(invoiceNumber || clientName).replace(/\s+/g, '_')}.pdf`,
          content: base64Data,
          encoding: 'base64',
        },
      ],
    });

    // Mark invoice as Sent to Client in DB
    if (invoiceId) {
      await Invoice.findOneAndUpdate(
        { _id: invoiceId, userId: req.user._id },
        { emailSent: true }
      );
    } else if (invoiceNumber) {
      await Invoice.findOneAndUpdate(
        { invoiceNumber, userId: req.user._id },
        { emailSent: true }
      );
    }

    res.status(200).json({ message: `Invoice PDF emailed to ${client.email}!` });
  } catch (error) {
    console.error('Send Invoice PDF Error:', error);
    res.status(500).json({ message: 'Failed to email invoice PDF. Check .env credentials.' });
  }
};

const sendReminder = async (req, res) => {
  try {
    const invoice = await Invoice.findOne({
      _id: req.params.id,
      userId: req.user._id,
    });
    if (!invoice) return res.status(404).json({ message: 'Invoice not found' });

    const client = await Client.findOne({ name: invoice.clientName, userId: req.user._id });
    if (!client || !client.email) {
      return res.status(404).json({ message: 'Client email not found' });
    }

    const settings = await CompanySettings.findOne({ userId: req.user._id });
    await transporter.sendMail({
      from: process.env.EMAIL_USER,
      to: client.email,
      subject: `Payment Reminder: ₹${invoice.pending} Pending`,
      html: `
        <div style="font-family: sans-serif; padding: 20px; border: 1px solid #eee; border-radius: 8px;">
          <h2 style="color: #dc2626;">Payment Reminder</h2>
          <p>Hi ${invoice.clientName},</p>
          <p>This is a friendly reminder regarding your pending invoice balance.</p>
          <ul>
            <li><strong>Total Cost:</strong> ₹${invoice.totalAmount}</li>
            <li><strong>Paid:</strong> ₹${invoice.paid}</li>
            <li><strong>Pending Balance:</strong> <strong style="color: #dc2626;">₹${invoice.pending}</strong></li>
          </ul>
          ${settings?.upiId ? `<p><strong>UPI ID:</strong> ${settings.upiId}</p>` : ''}
          <p>Please clear the balance at your earliest convenience. Thank you!</p>
        </div>
      `,
    });

    res.status(200).json({ message: `Reminder email sent to ${client.email}!` });
  } catch (error) {
    console.error('Reminder Error:', error);
    res.status(500).json({ message: 'Failed to send reminder email.' });
  }
};

const triggerAutoReminders = async (req, res) => {
  try {
    const pendingInvoices = await Invoice.find({
      pending: { $gt: 0 },
      userId: req.user._id,
    });
    let sentCount = 0;

    for (const invoice of pendingInvoices) {
      const client = await Client.findOne({ name: invoice.clientName, userId: req.user._id });
      if (client && client.email) {
        await transporter.sendMail({
          from: process.env.EMAIL_USER,
          to: client.email,
          subject: `Payment Follow-up: ₹${invoice.pending} Pending`,
          html: `
            <div style="font-family: sans-serif; padding: 20px;">
              <h3>Payment Reminder</h3>
              <p>Hi ${invoice.clientName}, you have a pending balance of <strong>₹${invoice.pending}</strong>.</p>
            </div>
          `,
        });
        sentCount++;
      }
    }

    res.status(200).json({ message: `Auto-reminders sent to ${sentCount} client(s)!` });
  } catch (error) {
    console.error('Auto-Reminder Error:', error);
    res.status(500).json({ message: 'Failed to trigger auto-reminders.' });
  }
};

module.exports = {
  getInvoices,
  createInvoice,
  updateInvoice,
  deleteInvoice,
  updatePayment,
  sendInvoicePDF,
  sendReminder,
  triggerAutoReminders,
};