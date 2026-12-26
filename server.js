const express = require('express');
const cors = require('cors');
const dotenv = require('dotenv');
const connectDB = require('./config/db');

// Load env variables
dotenv.config();

// Connect to MongoDB
connectDB();

const app = express();

const startCronJobs = require('./utils/cronJobs');
startCronJobs();

// Middleware
app.use(cors());
app.use(
  express.json({
    limit: '10mb',
    verify: (req, res, buf) => {
      if (req.originalUrl.includes('/subscriptions/webhook')) {
        req.rawBody = buf;
      }
    },
  })
);


// Routes
app.use('/api/clients', require('./routes/clientRoutes'));
// Routes
app.use('/api/clients', require('./routes/clientRoutes'));
app.use('/api/quotations', require('./routes/quotationRoutes'));
app.use('/api/invoices', require('./routes/invoiceRoutes'));
app.use('/api/settings', require('./routes/settingsRoutes'));
app.use('/api/auth', require('./routes/authRoutes'));
app.use('/api/admin', require('./routes/adminRoutes'));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ limit: '10mb', extended: true }));
app.use('/api/subscriptions', require('./routes/subscriptionRoutes'));
app.use('/api/contact', require('./routes/contactRoutes'));
app.use('/api/portal', require('./routes/portalRoutes'));

// Basic route to test if server is running
app.get('/', (req, res) => {
  res.send('Financialy API is running...');
});

const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});