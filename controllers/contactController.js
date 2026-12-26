const crypto = require('crypto');
const nodemailer = require('nodemailer');
const ContactMessage = require('../models/ContactMessage');
const User = require('../models/User');
const Plan = require('../models/Plan');

// Helper: Create Nodemailer transporter from .env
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

// @desc    Public Landing Page Contact Form Submit
// @route   POST /api/contact
// @access  Public
const submitContactForm = async (req, res) => {
  try {
    const { name, email, phone, company, subject, message } = req.body;
    if (!name || !email || !message) {
      return res.status(400).json({ message: 'Name, email, and message are required.' });
    }

    const lead = await ContactMessage.create({
      name: name.trim(),
      email: email.trim().toLowerCase(),
      phone: (phone || '').trim(),
      company: (company || '').trim(),
      subject: (subject || 'Website Inquiry').trim(),
      message: message.trim(),
      status: 'new',
    });

    // Notify Root Admin via email if configured
    const transporter = createMailTransporter();
    if (transporter) {
      const adminEmail = process.env.ADMIN_EMAIL || process.env.EMAIL_USER;
      transporter
        .sendMail({
          from: `"Financialy Leads" <${process.env.EMAIL_USER}>`,
          to: adminEmail,
          subject: `New Website Lead: ${lead.name} (${lead.subject})`,
          html: `
            <div style="font-family: Arial, sans-serif; padding: 20px; border: 1px solid #e5e7eb; border-radius: 10px;">
              <h2 style="color: #2563eb; margin-top: 0;">New Inquiry from Financialy Website</h2>
              <p><strong>Name:</strong> ${lead.name}</p>
              <p><strong>Email:</strong> ${lead.email}</p>
              ${lead.phone ? `<p><strong>Phone:</strong> ${lead.phone}</p>` : ''}
              ${lead.company ? `<p><strong>Company:</strong> ${lead.company}</p>` : ''}
              <p><strong>Subject:</strong> ${lead.subject}</p>
              <hr style="border: none; border-top: 1px solid #e5e7eb; margin: 14px 0;" />
              <p style="white-space: pre-wrap;">${lead.message}</p>
            </div>
          `,
        })
        .catch((err) => console.warn('Admin lead email notification skipped:', err.message));
    }

    res.status(201).json({
      message: 'Thank you! Your inquiry has been received. Our team will reach out shortly.',
      leadId: lead._id,
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Get all contact leads for Root Admin
// @route   GET /api/contact/admin
// @access  Root Admin
const getAllContactLeads = async (req, res) => {
  try {
    const leads = await ContactMessage.find().sort({ createdAt: -1 });
    res.json(leads);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Update lead status or internal admin notes
// @route   PUT /api/contact/admin/:id
// @access  Root Admin
const updateContactLead = async (req, res) => {
  try {
    const { status, adminNotes } = req.body;
    const lead = await ContactMessage.findById(req.params.id);
    if (!lead) return res.status(404).json({ message: 'Lead not found.' });

    if (status) lead.status = status;
    if (typeof adminNotes === 'string') lead.adminNotes = adminNotes;

    await lead.save();
    res.json(lead);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Send direct email reply to a website lead
// @route   POST /api/contact/admin/:id/reply
// @access  Root Admin
const replyToContactLead = async (req, res) => {
  try {
    const { subject, replyMessage } = req.body;
    if (!replyMessage || !replyMessage.trim()) {
      return res.status(400).json({ message: 'Reply message cannot be empty.' });
    }

    const lead = await ContactMessage.findById(req.params.id);
    if (!lead) return res.status(404).json({ message: 'Lead not found.' });

    const transporter = createMailTransporter();
    if (!transporter) {
      return res.status(500).json({
        message: 'Email SMTP is not configured in server .env (EMAIL_USER / EMAIL_PASS).',
      });
    }

    await transporter.sendMail({
      from: `"Financialy Support" <${process.env.EMAIL_USER}>`,
      to: lead.email,
      subject: subject?.trim() || `Re: ${lead.subject} - Financialy`,
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: auto; padding: 24px; border: 1px solid #e5e7eb; border-radius: 12px;">
          <h3 style="color: #0f172a; margin-top: 0;">Hi ${lead.name},</h3>
          <p style="color: #334155; line-height: 1.6; white-space: pre-wrap;">${replyMessage.trim()}</p>
          <hr style="border: none; border-top: 1px solid #e5e7eb; margin: 20px 0;" />
          <p style="font-size: 12px; color: #64748b;">Best regards,<br/><strong>Financialy Team</strong></p>
        </div>
      `,
    });

    if (lead.status === 'new') {
      lead.status = 'contacted';
    }
    lead.repliedAt = new Date();
    lead.lastReplyMessage = replyMessage.trim();
    await lead.save();

    res.json({
      message: `Reply sent to ${lead.email}!`,
      lead,
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    1-Click Convert Lead into a Trial Business Admin Workspace
// @route   POST /api/contact/admin/:id/convert-trial
// @access  Root Admin
const convertLeadToTrial = async (req, res) => {
  try {
    const { trialDays = 14, planName = 'Pro Agency' } = req.body;
    const lead = await ContactMessage.findById(req.params.id);
    if (!lead) return res.status(404).json({ message: 'Lead not found.' });

    const existingUser = await User.findOne({ email: lead.email.toLowerCase() });
    if (existingUser) {
      return res.status(400).json({
        message: `An account with ${lead.email} already exists in the system.`,
      });
    }

    // Match an active Pro/Enterprise plan in DB if available
    const matchedPlan =
      (await Plan.findOne({ name: { $regex: new RegExp(`^${planName}$`, 'i') } })) ||
      (await Plan.findOne({ isActive: true }).sort({ monthlyPrice: -1 }));

    const tempPassword = `Fin@${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const trialEnd = new Date();
    trialEnd.setDate(trialEnd.getDate() + Number(trialDays || 14));

    const newUser = await User.create({
      name: lead.name,
      email: lead.email.toLowerCase(),
      password: tempPassword,
      role: 'business_admin',
      companyName: lead.company || `${lead.name}'s Agency`,
      plan: matchedPlan?.name || planName,
      planId: matchedPlan?._id || null,
      billingCycle: 'monthly',
      subscriptionEndsAt: trialEnd,
      mustChangePassword: true,
      isActive: true,
    });

    lead.status = 'converted';
    lead.convertedUserId = newUser._id;
    await lead.save();

    // Send Trial Credentials Email
    const transporter = createMailTransporter();
    if (transporter) {
      const loginUrl = `${process.env.CLIENT_URL || 'http://localhost:5173'}/login`;
      transporter
        .sendMail({
          from: `"Financialy Onboarding" <${process.env.EMAIL_USER}>`,
          to: lead.email,
          subject: `Your ${trialDays}-Day Financialy Trial Workspace is Ready!`,
          html: `
            <div style="font-family: Arial, sans-serif; max-width: 600px; margin: auto; padding: 24px; border: 1px solid #e5e7eb; border-radius: 12px;">
              <h2 style="color: #2563eb; margin-top: 0;">Welcome to Financialy, ${lead.name}!</h2>
              <p style="color: #334155;">We have provisioned a <strong>${trialDays}-day free trial</strong> of <strong>${newUser.plan}</strong> for your agency.</p>
              <div style="background: #f8fafc; padding: 16px; border-radius: 8px; border: 1px solid #e2e8f0; margin: 16px 0;">
                <p style="margin: 4px 0;"><strong>Login URL:</strong> <a href="${loginUrl}">${loginUrl}</a></p>
                <p style="margin: 4px 0;"><strong>User ID (Email):</strong> ${lead.email}</p>
                <p style="margin: 4px 0;"><strong>Temporary Password:</strong> <code>${tempPassword}</code></p>
                <p style="margin: 4px 0;"><strong>Trial Valid Until:</strong> ${trialEnd.toLocaleDateString('en-IN')}</p>
              </div>
              <p style="font-size: 12px; color: #64748b;">You will be prompted to set a permanent password on your first login.</p>
            </div>
          `,
        })
        .catch((err) => console.warn('Trial welcome email failed:', err.message));
    }

    res.status(201).json({
      message: `${trialDays}-day trial workspace created for ${lead.name}!`,
      lead,
      credentials: {
        email: lead.email,
        tempPassword,
        plan: newUser.plan,
        trialEndsAt: trialEnd,
      },
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Delete contact lead
// @route   DELETE /api/contact/admin/:id
// @access  Root Admin
const deleteContactLead = async (req, res) => {
  try {
    const lead = await ContactMessage.findById(req.params.id);
    if (!lead) return res.status(404).json({ message: 'Lead not found.' });
    await lead.deleteOne();
    res.json({ message: 'Inquiry deleted.' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

module.exports = {
  submitContactForm,
  getAllContactLeads,
  updateContactLead,
  replyToContactLead,
  convertLeadToTrial,
  deleteContactLead,
};