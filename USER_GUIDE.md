# Financialy — Client User Guide

Welcome to **Financialy**, your all-in-one agency workspace for smart quotations, GST invoices, scannable UPI QR payments, and interactive client portals.

This guide covers:
- **Part A:** Agency Workspace Guide (for Business Admins & Teams)
- **Part B:** End-Client Portal Guide (for your clients opening `/portal/...` links)
- **Part C:** Common Questions & Troubleshooting

---

## Part A: Agency Workspace Guide

### 1. Purchasing a Plan & First Login
1. Visit the Financialy landing page and scroll to **Pricing**.
2. Choose **Monthly**, **Yearly**, or the one-time **Founding Lifetime** plan, then click **Start Now** (or **Claim Lifetime Deal**).
3. Enter your **Full Name**, **Work Email** (this becomes your Login ID), and optional **Company / Agency Name**.
4. Complete checkout via Razorpay (UPI, Card, Netbanking, etc.).
5. After payment verification, your workspace credentials (Login URL, Email, and Temporary Password) are emailed to your inbox.
6. Sign in at **`/login`**. For security, set your own permanent password when prompted on first login.
   - *Tip:* If you forget your password later, use the OTP reset flow on the login screen.

### 2. One-Time Workspace Setup (`Settings`)
Open **Settings** from the left sidebar before sending your first document:
- **Company Branding:** Add your Agency Name, Address, Email, Phone, GSTIN, and upload your Logo.
- **Default GST Rate:** Set your standard tax rate (defaults to `18%` if unset).
- **UPI ID:** Add your valid merchant or business UPI ID (e.g., `yourname@okicici`). This enables scannable pre-filled UPI QR codes inside invoices and client portals.
- **Rate Card & Tech Stack Preferences:** Configure your service pricing rules and preferred tech stacks so the Smart Quotation Generator produces realistic 3-tier estimates.

### 3. Managing Clients (`Clients`)
1. Open **Clients** from the sidebar.
2. Add each client's Name and Email address (client emails are automatically picked up when emailing PDFs, reminders, and interactive portal links).

### 4. Creating & Sending Quotations (`Quotations`)
1. Open **Quotations** from the sidebar.
2. Select a client and enter the project requirement. Click **Smart Auto-Generate** to generate a structured quotation with deliverables, timeline, tech stack, GST, and payment milestones.
3. Review or adjust items directly in the form — the **Branded Preview (Client View)** on the right updates live.
4. Click **Theme** to switch layouts or unlock designer PDF themes from the **PDF Theme Marketplace** (Classic Royal Blue is included free; paid themes unlock permanently via one-time Razorpay checkout).
5. Click **Save Quotation**.
   - Financialy automatically creates a linked **`Pending` Invoice** for that quotation. Any later edits to the quotation automatically synchronize the linked invoice while preserving any amount already paid.
6. Choose how to deliver it:
   - **Download PDF:** Save a local branded PDF file.
   - **Send PDF to Client:** Email the PDF attachment directly (marks quote status as `Sent`).
   - **Share Portal** *(Recommended)*: Generates a private online link (`/portal/...`) where your client can review, request changes, or approve online with one click.

### 5. Handling Client Revision Requests
When a client clicks **Request Changes** on their portal:
- You receive an email notification (when SMTP is configured).
- The quotation row changes to **`Revision Requested`** in **Saved Quotations History** and appears under the **Revision Requested** filter tab.
- Click the **Edit** (pencil) icon on that quote to see the client's revision note at the top of the page.
- Update deliverables, timeline, or pricing, then click **Update Quotation**.
- Click **Share Portal → Send** to resend the updated proposal using the **same portal link** (resets status back to active/`Sent` automatically).

### 6. Managing Invoices & Payment Tracking (`Invoices`)
Open **Invoices** from the sidebar:
- **Search & Filter:** Filter by `All`, `Pending`, `Partially Paid`, `Paid`, or `Overdue`, or search by client name / invoice number.
- **Share Portal:** Send the interactive invoice & UPI QR payment page to your client.
- **Record Payment (Manual):** Click the **₹** icon on any invoice with a pending balance to record a partial or full payment with receipt proof.
- **Reminders:** Click the **Mail** icon on a single invoice to send a payment reminder, or click **Auto-Remind All Pending** at the top to trigger reminders across pending invoices.
- **Download / Edit:** Click the **Edit** icon to adjust line items, change the PDF theme, download the PDF, or email it.

### 7. Verifying Client Payment Screenshots (`Pending Client Payment Proofs`)
When a client pays via UPI and uploads a screenshot on their portal, a blue verification panel appears at the top of the **Invoices** page:
1. Click the **screenshot thumbnail** to inspect the image fullscreen along with amount, mode, and UTR reference number.
2. **Always verify the UTR and amount in your actual bank/UPI statement before approving.**
3. Click **Verify & Credit** to confirm:
   - Financialy automatically adds the amount to `Paid`, recalculates `Pending`, and sets status to **`Partially Paid`** or **`Paid`**.
   - The client's portal updates to **`VERIFIED`** (and an email receipt is sent if SMTP is configured).
4. If the screenshot is unclear or missing from your bank statement, click **Reject**, enter a clear reason, and click **Confirm Reject** so your client is notified to re-upload.
5. Once all pending proofs are processed, the panel collapses into **Payment Proofs History** so you can expand, search by UTR/client/invoice `#`, and audit verified or rejected proofs anytime.

### 8. Quick Navigation Tip
Press **`Ctrl+K`** (or use the Command Palette) inside the Business Admin workspace to jump between pages faster.

---

## Part B: End-Client Portal Guide (No Login Required)

When an agency shares a Financialy portal link (`/portal/...`), clients can view and act without creating an account:

1. **Review the Proposal:** Inspect project scope, deliverables, tech stack, milestones, GST breakdown, and terms.
2. **Request Changes (Optional):** Enter specific revision feedback and submit it directly to the agency. Your requested note remains visible on the page while awaiting the updated quote.
3. **Approve Proposal:** Enter your name (and optional note) and click **Approve & Generate Invoice**. The same page switches immediately into the live **Invoice** view.
4. **Pay via UPI QR:** Scan the pre-filled UPI QR code using your UPI app (or choose partial/50% milestone amount if offered) and complete the transfer.
5. **Upload Payment Proof (Mandatory):** Enter the exact **Amount Paid**, **Payment Mode**, and **UTR / Transaction Reference Number**, attach a clear screenshot (**PNG, JPG, or WebP, max ~3 MB**), and click **Submit Payment Proof**.
6. **Track Verification:** Your submission displays **`PENDING`** until the agency confirms the funds in their bank account, then updates to **`VERIFIED`** (or **`REJECTED`** with the reason so you can re-upload).

*Note: UPI payments made through a client portal go directly to the invoicing agency's own bank/UPI account — not to Financialy. Contact the agency directly for project payment questions or refunds.*

---

## Part C: Troubleshooting & Billing Support

- **Portal link says "This site can't be reached":** Make sure you are opening a live deployed link (not a developer `localhost` URL) and that your internet connection is active.
- **No UPI QR code appears:** Ask the agency admin to add a valid **UPI ID** under **Settings**.
- **Screenshot upload rejected:** Confirm the file is PNG, JPG, or WebP and under ~3 MB, and fill in both Amount and UTR number.
- **Login credentials email not received after checkout:** Check Spam/Promotions folders first. If missing after 15 minutes, email support with your checkout email and Razorpay Payment ID (`pay_...`).
- **Legal & Policies:** Review `/privacy-policy`, `/terms-and-conditions`, and `/refund-policy` directly from the website footer.