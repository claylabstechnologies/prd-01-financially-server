# Financialy — Agency Revenue, Quotation & Billing OS

Financialy is a multi-tenant MERN + Python SaaS application built for freelancers, studios, and digital agencies to generate 3-tier project quotations, maintain auto-synchronized GST invoices, collect payments via pre-filled UPI QR codes with mandatory screenshot audit queues, and manage SaaS subscriptions + PDF template unlocks through Razorpay Checkout.

---

## Table of Contents
1. [Key Features](#key-features)
2. [Tech Stack](#tech-stack)
3. [Architecture & Repository Layout](#architecture--repository-layout)
4. [Environment Variables](#environment-variables)
5. [Local Development Setup](#local-development-setup)
6. [Database Models & Status Lifecycles](#database-models--status-lifecycles)
7. [API Reference](#api-reference)
8. [Core Workflows](#core-workflows)
9. [Testing](#testing)
10. [Security & Multi-Tenancy Notes](#security--multi-tenancy-notes)
11. [Deployment & Razorpay Live KYC Checklist](#deployment--razorpay-live-kyc-checklist)
12. [Future Enhancements Roadmap](#future-enhancements-roadmap)

---

## Key Features

### Public SaaS Website & Legal Compliance
- Interactive landing page (`LandingPage.jsx`) with 3D hero stage, ROI calculator, dynamic INR pricing catalog, template gallery, FAQ, and contact/sales inquiry form.
- Razorpay Checkout integration (`CheckoutModal.jsx`) supporting `razorpay` (Test/Live), `free` (`₹0`), and `sandbox` (when keys are absent) modes with automatic tenant provisioning and temporary credential emails.
- Public KYC-ready legal pages (`/privacy-policy`, `/terms-and-conditions`, `/refund-policy`) sharing centralized metadata (`src/config/legalConfig.js`).

### Business Admin Workspace
- **Smart Quotation Engine:** Python child-process generator (`server/python/quote_engine.py`) paired with custom rate card & tech stack preferences.
- **Auto-Synced Quotations ↔ Invoices:** Saving a quotation auto-creates a linked `Pending` invoice; updating a quotation recalculates total, `pending`, and status (`Pending` / `Partially Paid` / `Paid`) while preserving existing payments.
- **PDF & Canvas Live Previews:** Client-side vector PDF export (`jsPDF` + `jspdf-autotable`) and custom Canvas template rendering (`canvasPdfRenderer.js`), plus an in-app **PDF Theme Marketplace** (`TemplateStoreModal.jsx`).
- **Interactive Client Portals (`/portal/:token`):** Tokenized public view where end clients approve quotes, submit revision notes, scan UPI QR codes, and upload mandatory settlement screenshots.
- **Payment Proof Verification Queue (`PortalProofsPanel.jsx`):** Expandable pending queue + searchable audit history (`Pending`, `Verified`, `Rejected`, `All`) with fullscreen screenshot lightbox and inline rejection modal.
- **Automated Reminders & Command Palette:** Single/bulk invoice payment reminders via Nodemailer and keyboard shortcut command palette (`CommandPalette.jsx`).

### Root Admin & Temporary Admin
- Multi-section control console (`RootAdminPage.jsx`) covering platform overview, tenant management & impersonation (`Login As`), data view, pricing plan CRUD, template store CRUD, orders, leads, system controls (maintenance mode, broadcast banner), and audit logs.
- Read-only `temp_admin` mode with expiration display.

---

## Tech Stack

| Layer | Technology |
| :--- | :--- |
| Frontend | React (Vite), React Router DOM, Tailwind CSS, Lucide React |
| PDF & Visual Rendering | `jspdf`, `jspdf-autotable`, `CanvasLivePreview`, `canvasPdfRenderer.js` |
| Backend | Node.js (18+ recommended for native `fetch`), Express |
| Database | MongoDB with Mongoose |
| Quotation Engine | Python (target environment: Python 3.14 on Windows) spawned via `child_process.spawn` |
| Payments | Razorpay Orders REST API + Checkout SDK (`checkout.razorpay.com/v1/checkout.js`) + HMAC-SHA256 verification |
| Email | Nodemailer (SMTP / Gmail App Password) |
| Testing | Jest (backend), Python `unittest` (quote engine contract), Vitest + React Testing Library (frontend) |

---

## Architecture & Repository Layout

```text
financialy/
├── src/
│   ├── App.jsx                          # RootRouter, WorkspaceShell, role guards, public legal/portal routes
│   ├── config/legalConfig.js            # Brand, legal entity, support email/phone/address, refund timelines
│   ├── services/api.js                  # Shared Axios client
│   ├── utils/
│   │   ├── razorpay.js                  # On-demand Razorpay Checkout script loader
│   │   └── canvasPdfRenderer.js         # Freeform vector template → jsPDF renderer
│   ├── context/                         # AuthContext, ToastContext, ThemeContext, SystemConfigContext
│   ├── components/
│   │   ├── auth/ForcePasswordModal.jsx  # First-login permanent password enforcement
│   │   ├── common/                      # Card, Button, TableToolbar, TemplateStoreModal,
│   │   │                                # CanvasLivePreview, SharePortalButton, PortalProofsPanel, CommandPalette
│   │   ├── invoices/                    # InvoiceForm, InvoicePreview, PaymentModal
│   │   ├── quotations/                  # QuoteForm, QuotePreview
│   │   ├── landing/                     # CheckoutModal, Hero3DStage, ParticleGridCanvas, TiltCard3D,
│   │   │                                # RoiCalculator, ContactSection, scroll showcase components
│   │   ├── layout/Sidebar.jsx
│   │   └── legal/LegalLayout.jsx
│   ├── pages/                           # LandingPage, AuthPage, DashboardPage, ClientsPage, QuotationPage,
│   │                                    # InvoicesPage, SettingsPage, RootAdminPage, ClientPortalPage,
│   │                                    # PrivacyPolicyPage, TermsPage, RefundPolicyPage
│   └── test/setup.js                    # Vitest jest-dom setup
├── server/
│   ├── server.js                        # Express entry point (must capture rawBody on /subscriptions/webhook)
│   ├── controllers/
│   │   ├── quotationController.js       # CRUD, auto-invoice sync, Python spawn, PDF email
│   │   ├── portalController.js          # Portal links, quote approve/revise, proof upload & verify
│   │   └── subscriptionController.js    # Catalog seeding, Razorpay orders/verify/webhook, admin CRUD
│   ├── routes/
│   │   └── subscriptionRoutes.js        # Public, private & root_admin subscription/template routes
│   ├── middleware/authMiddleware.js     # protect & authorize('root_admin') guards
│   ├── models/                          # User, Client, CompanySettings, Quotation, Invoice,
│   │                                    # PortalLink, Plan, TemplateItem, Order, AuditLog
│   ├── python/quote_engine.py           # Stdin → stdout JSON 3-tier quotation engine
│   ├── jest.config.js
│   └── tests/                           # Jest controller unit tests + Python unittest smoke test
├── USER_GUIDE.md
└── README.md