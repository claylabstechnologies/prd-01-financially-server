const Quotation = require('../models/Quotation');
const Invoice = require('../models/Invoice');
const CompanySettings = require('../models/CompanySettings');
const Client = require('../models/Client');
const nodemailer = require('nodemailer');
const { spawn } = require('child_process');
const path = require('path');

const transporter = nodemailer.createTransport({
  service: 'gmail',
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS,
  },
});

const getQuotations = async (req, res) => {
  try {
    const quotations = await Quotation.find({ userId: req.user._id }).sort({ createdAt: -1 });
    res.status(200).json(quotations);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

const createQuotation = async (req, res) => {
  try {
    const quotation = await Quotation.create({
      ...req.body,
      userId: req.user._id,
    });

    // Auto-create linked Invoice with full itemized breakdown for this tenant
    const dueDate = new Date();
    dueDate.setDate(dueDate.getDate() + 7);

    await Invoice.create({
      userId: req.user._id,
      quotationId: quotation._id,
      clientName: quotation.clientName,
      items: quotation.items || [],
      subtotal: quotation.subtotal || 0,
      gstRate: quotation.gstRate ?? 18,
      gstAmount: quotation.gstAmount || 0,
      totalAmount: quotation.totalAmount,
      paid: 0,
      pending: quotation.totalAmount,
      dueDate,
      status: 'Pending',
      emailSent: false,
    });

    res.status(201).json(quotation);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

const updateQuotation = async (req, res) => {
  try {
    const updated = await Quotation.findOneAndUpdate(
      { _id: req.params.id, userId: req.user._id },
      req.body,
      { returnDocument: 'after', runValidators: true }
    );
    if (!updated) {
      return res.status(404).json({ message: 'Quotation not found' });
    }

    // Auto-sync respective Invoice if linked
    const linkedInvoice = await Invoice.findOne({
      quotationId: updated._id,
      userId: req.user._id,
    });
    if (linkedInvoice) {
      const newTotal = Number(updated.totalAmount) || 0;
      const alreadyPaid = Number(linkedInvoice.paid) || 0;
      const newPending = Math.max(0, newTotal - alreadyPaid);
      const newStatus =
        newPending === 0 && newTotal > 0
          ? 'Paid'
          : alreadyPaid > 0
          ? 'Partially Paid'
          : 'Pending';

      linkedInvoice.clientName = updated.clientName;
      linkedInvoice.items = updated.items || [];
      linkedInvoice.subtotal = updated.subtotal || 0;
      linkedInvoice.gstRate = updated.gstRate ?? 18;
      linkedInvoice.gstAmount = updated.gstAmount || 0;
      linkedInvoice.totalAmount = newTotal;
      linkedInvoice.pending = newPending;
      linkedInvoice.status = newStatus;

      await linkedInvoice.save();
    }

    res.status(200).json(updated);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

const deleteQuotation = async (req, res) => {
  try {
    const deleted = await Quotation.findOneAndDelete({
      _id: req.params.id,
      userId: req.user._id,
    });
    if (!deleted) {
      return res.status(404).json({ message: 'Quotation not found' });
    }
    res.status(200).json({ message: 'Quotation deleted successfully' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

const generateAIQuotation = async (req, res) => {
  try {
    const { clientName, requirement, minAmount } = req.body;
    if (!requirement) {
      return res.status(400).json({ message: 'Client requirement is required' });
    }

    const settings = await CompanySettings.findOne({ userId: req.user._id });
    const rateCard = settings?.rateCard || {};
    const techStackPreferences = settings?.techStackPreferences || {};

    const scriptPath = path.join(__dirname, '../python/quote_engine.py');
    const pythonProcess = spawn('python', [scriptPath]);

    let output = '';
    let errorOutput = '';

    pythonProcess.stdout.on('data', (chunk) => {
      output += chunk.toString();
    });

    pythonProcess.stderr.on('data', (chunk) => {
      errorOutput += chunk.toString();
    });

    pythonProcess.on('close', (code) => {
      if (code !== 0) {
        console.error('Python Engine Error:', errorOutput);
        return res.status(500).json({ message: 'Python quotation generator failed.' });
      }
      try {
        const result = JSON.parse(output);
        return res.status(200).json(result);
      } catch (parseErr) {
        console.error('JSON Parse Error:', output);
        return res.status(500).json({ message: 'Invalid response from Python engine.' });
      }
    });

    pythonProcess.stdin.write(
      JSON.stringify({ clientName, requirement, minAmount, rateCard, techStackPreferences })
    );
    pythonProcess.stdin.end();
  } catch (error) {
    console.error('Quotation Engine Error:', error);
    res.status(500).json({ message: 'Quotation generation failed.' });
  }
};

const sendQuotationEmail = async (req, res) => {
  try {
    const { clientName, totalAmount, timeline, pdfBase64 } = req.body;

    const client = await Client.findOne({ name: clientName, userId: req.user._id });
    if (!client || !client.email) {
      return res.status(404).json({ message: 'Client email not found in DB' });
    }

    const settings = await CompanySettings.findOne({ userId: req.user._id });
    const companyName = settings?.companyName || 'Financialy Agency';
    const base64Data = pdfBase64.split('base64,')[1];

    const mailOptions = {
      from: process.env.EMAIL_USER,
      to: client.email,
      subject: `Project Quotation from ${companyName} - ₹${Number(totalAmount).toLocaleString()}`,
      html: `
        <div style="font-family: sans-serif; padding: 20px; border: 1px solid #eee; border-radius: 8px;">
          <h2 style="color: #2563eb;">Project Quotation</h2>
          <p>Hi ${clientName},</p>
          <p>Please find attached the detailed project quotation from <strong>${companyName}</strong>.</p>
          <ul>
            <li><strong>Estimated Timeline:</strong> ${timeline || 'As discussed'}</li>
            <li><strong>Grand Total:</strong> ₹${Number(totalAmount).toLocaleString()}</li>
          </ul>
          <p>Review the attached PDF for the itemized breakdown, payment schedule, and terms. Let us know once you're ready to kick off!</p>
          <p style="margin-top: 20px; color: #555;">Regards,<br/><strong>${companyName}</strong></p>
        </div>
      `,
      attachments: [
        {
          filename: `Quotation_${clientName.replace(/\s+/g, '_')}.pdf`,
          content: base64Data,
          encoding: 'base64',
        },
      ],
    };

    await transporter.sendMail(mailOptions);
    res.status(200).json({ message: `Quotation PDF emailed to ${client.email}!` });
  } catch (error) {
    console.error('Send Quotation Email Error:', error);
    res.status(500).json({ message: 'Failed to email quotation PDF. Check .env credentials.' });
  }
};

module.exports = {
  getQuotations,
  createQuotation,
  updateQuotation,
  deleteQuotation,
  generateAIQuotation,
  sendQuotationEmail,
};