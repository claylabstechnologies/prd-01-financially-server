const cron = require('node-cron');
const Invoice = require('../models/Invoice');
const Client = require('../models/Client');
const nodemailer = require('nodemailer');

const transporter = nodemailer.createTransport({
  service: 'gmail',
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS,
  },
});

const startCronJobs = () => {
  // Runs every day at 9:00 AM ('0 9 * * *')
  cron.schedule('0 9 * * *', async () => {
    console.log('Running Daily Payment Reminder Cron Job...');
    try {
      const today = new Date();
      const pendingInvoices = await Invoice.find({
        pending: { $gt: 0 },
        dueDate: { $lte: today },
      });

      for (const invoice of pendingInvoices) {
        const client = await Client.findOne({ name: invoice.clientName });
        if (client && client.email) {
          await transporter.sendMail({
            from: process.env.EMAIL_USER,
            to: client.email,
            subject: `Payment Due Reminder: ₹${invoice.pending} Pending`,
            html: `
              <div style="font-family: sans-serif; padding: 20px; border: 1px solid #eee; border-radius: 8px;">
                <h2 style="color: #2563eb;">Automated Payment Reminder</h2>
                <p>Hi ${invoice.clientName},</p>
                <p>Your payment is due. Here is your current summary:</p>
                <ul>
                  <li><strong>Total Cost:</strong> ₹${invoice.totalAmount}</li>
                  <li><strong>Paid:</strong> ₹${invoice.paid}</li>
                  <li><strong>Pending Balance:</strong> <span style="color: red;">₹${invoice.pending}</span></li>
                </ul>
                <p>Please clear the pending balance at your earliest convenience. Thank you!</p>
              </div>
            `,
          });
          console.log(`Auto-reminder sent to ${client.email}`);
        }
      }
    } catch (error) {
      console.error('Cron Job Error:', error.message);
    }
  });

  console.log('Daily Auto-Reminder Cron Job Scheduled (9:00 AM)');
};

module.exports = startCronJobs;