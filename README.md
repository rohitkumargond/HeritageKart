# 🪔 HeritageKart — India’s Heritage, Delivered to Your Doorstep

An Indian Handicrafts Marketplace built with **HTML, CSS, Vanilla JavaScript, Node.js, Express.js, and MySQL**.

## 🔑 Access Control

Staff roles never see the storefront. Their nav shows a single **Dashboard** link, and if they open a shopping
page directly (`index`, `products`, `product-details`, `cart`, `checkout`, `wishlist`) they are redirected
straight back to their own dashboard.

1. **Guest** — Browse products, states and craft stories; local Wishlist; purchase/cart/account actions redirect to `login.html`.
2. **Buyer (`dashboard.html`)** — Orders with animated status lines, cancel-before-processing, Return Requests, Invoices & GI Certificates, Payment Ledger, past Support conversations, and Profile.
3. **Seller (`seller.html`)** — Catalog (image + dispatch cutoff), Incoming Orders, Return decisions (product image shown before rejecting), Payouts with a horizontal transit line, KYC (tab hides once verified), and past Support conversations.
4. **Field Verification Officer (`field-officer.html`)** — On-site inspection queue with Approve and **Reject**, geotag/address/purity checks, compliance scoring and a digital signature hash.
5. **Admin (`admin.html`)** — Two-step KYC approval (blocked until the Field Officer completes the audit), animated License Revocation, Vouchers, Gift Cards, Global Broadcasts, Disputes and Audit Logs. *No Orders tab, no storefront.*
6. **Support (`support.html`)** — Buyer and seller conversations as separate past threads, coloured status/priority dots, role/status/priority filters, reply macros and refunds.
7. **FinOps (`finops.html`)** — Fraud Shield, AML PAN verification (modal), Payout advancement, Returns refunds and Security Logs.

## 🏷️ Label Conventions
- Portal nav links are all labelled **Dashboard**; each portal's tabs are single words
  (`Orders / Ledger / Support / Profile`, `Products / Orders / Returns / Payments / KYC / Support`, …).
- "Escrow" appears in user-facing copy as **Payment / Transaction / Secure Checkout**.
- "Super Admin" → **Admin**; "Ministry Field Officer" → **Field Verification Officer**.
- Gift cards are entered at **checkout only** (there is no Gift Cards tab in the buyer dashboard).

## 🔐 Unified Login Demo Credentials (from `database/schema.sql`)
All authenticated roles sign in from `login.html`:
- **Buyer:** `aarav@example.com` / `customer123`
- **Verified Seller (Bihar):** `sitadevi@artisan.in` / `seller123`
- **Pending Seller (Gujarat — test two-step approval):** `kutchcraft@artisan.in` / `seller123`
- **Field Verification Officer:** `officer@heritagekart.in` / `officer123`
- **Admin:** `admin@heritagekart.in` / `admin123`
- **Customer Support:** `support@heritagekart.in` / `support123`
- **FinOps:** `finops@heritagekart.in` / `finops123`

## 🚀 Setup & Run
1. Import `database/schema.sql` into MySQL (`mysql -u root -p < database/schema.sql`).
2. Update `backend/.env` with your MySQL credentials.
3. Run `cd backend; npm start` and open `http://localhost:5000`.
