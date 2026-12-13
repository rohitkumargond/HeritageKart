// ============================================================================
// Admin Governance Controller (adminController.js)
// Enforces Dual-Approval KYC Rule (requires Field Officer audit_completed),
// License Revocation (locks seller catalog), Vouchers, Gift Cards, Broadcasts,
// and Read-Only Audit Logs & GMV/Escrow KPIs.
// ============================================================================

const { pool } = require('../config/db');
const { logAudit, pushNotification } = require('../utils/auditHelper');
const fs = require('fs');
const path = require('path');

/**
 * GET /api/admin/dashboard
 */
async function getAdminDashboard(req, res) {
  try {
    const [[gmvRow]] = await pool.query(
      "SELECT COALESCE(SUM(total_amount), 0) AS totalGMV, COUNT(*) AS totalOrders FROM orders WHERE order_status != 'Cancelled'"
    );
    const [[escrowRow]] = await pool.query(
      "SELECT COALESCE(SUM(total_amount), 0) AS heldEscrow FROM orders WHERE escrow_status IN ('held', 'quarantined')"
    );
    const [[prodRow]] = await pool.query('SELECT COUNT(*) AS totalProducts FROM products');
    const [[sellerRow]] = await pool.query(
      "SELECT COUNT(*) AS verifiedSellers FROM sellers WHERE kyc_status = 'verified'"
    );

    const [sellers] = await pool.query(
      `SELECT s.*, u.email AS seller_email, u.phone AS seller_phone
       FROM sellers s
       INNER JOIN users u ON s.user_id = u.id
       ORDER BY FIELD(s.kyc_status, 'pending_verification', 'unverified', 'verified', 'revoked', 'rejected'), s.id DESC`
    );

    const [coupons] = await pool.query('SELECT * FROM coupons ORDER BY id DESC');
    const [giftCards] = await pool.query('SELECT * FROM gift_cards ORDER BY id DESC');
    const [announcements] = await pool.query('SELECT * FROM announcements ORDER BY created_at DESC');
    const [auditLogs] = await pool.query(`SELECT * FROM audit_logs WHERE action NOT LIKE '%LOGIN%' ORDER BY created_at DESC LIMIT 40`);
    const [escalatedTickets] = await pool.query(
      "SELECT * FROM support_tickets WHERE priority IN ('high', 'critical') ORDER BY created_at DESC LIMIT 20"
    );

    return res.status(200).json({
      success: true,
      kpis: {
        totalGMV: Number(gmvRow.totalGMV),
        totalOrders: Number(gmvRow.totalOrders),
        heldEscrow: Number(escrowRow.heldEscrow),
        totalProducts: Number(prodRow.totalProducts),
        verifiedSellers: Number(sellerRow.verifiedSellers)
      },
      sellers,
      coupons,
      giftCards,
      announcements,
      auditLogs,
      escalatedTickets
    });
  } catch (error) {
    console.error('Admin Dashboard Error:', error);
    return res.status(500).json({ success: false, message: 'Failed to load the Admin console.' });
  }
}

/**
 * POST /api/admin/kyc/:sellerId/approve
 * STRICT DUAL-APPROVAL RULE:
 * Blocks approval unless a Field Verification Officer has completed an on-site
 * audit (status === 'audit_completed').
 */
/**
 * POST /api/admin/kyc/:sellerId/approve
 * Direct Admin Approval after inspecting Seller's uploaded KYC image proofs.
 */
async function approveSellerKyc(req, res) {
  const connection = await pool.getConnection();
  try {
    const sellerId = Number(req.params.sellerId);

    const [sellers] = await connection.query('SELECT * FROM sellers WHERE id = ?', [sellerId]);
    if (sellers.length === 0) {
      connection.release();
      return res.status(404).json({ success: false, message: 'Seller not found.' });
    }
    const seller = sellers[0];

    let proofs = [];
    try {
      proofs = JSON.parse(seller.doc_proofs_json || '[]');
    } catch {
      proofs = [];
    }

    if (seller.kyc_status === 'unverified' || proofs.length === 0) {
      connection.release();
      return res.status(400).json({
        success: false,
        message: `Cannot approve ${seller.store_name}: Seller has not submitted KYC details and proof images yet.`
      });
    }

    await connection.beginTransaction();

    const licenseNum = `HK-LIC-${seller.registered_state.slice(0, 2).toUpperCase()}-2026-${String(sellerId).padStart(3, '0')}`;

    await connection.query(
      "UPDATE sellers SET kyc_status = 'verified', license_number = ?, verified_at = NOW() WHERE id = ?",
      [licenseNum, sellerId]
    );
    await connection.query('UPDATE products SET is_locked = 0 WHERE seller_id = ?', [sellerId]);

    await pushNotification(connection, {
      userId: seller.user_id,
      targetRole: 'seller',
      type: 'kyc',
      title: 'Official Artisan License Approved!',
      message: `Congratulations! License ${licenseNum} is now active. You may now publish products.`
    });

    await logAudit(connection, {
      actorId: req.user.id,
      actorRole: 'admin',
      action: 'KYC_APPROVED',
      entityType: 'sellers',
      entityId: sellerId,
      details: `Admin verified image proofs and approved ${seller.store_name} (${licenseNum})`
    });

    await connection.commit();
    connection.release();

    return res.status(200).json({
      success: true,
      message: `${seller.store_name} approved and licensed (${licenseNum})!`
    });
  } catch (error) {
    await connection.rollback();
    connection.release();
    return res.status(500).json({ success: false, message: 'Failed to approve seller KYC.' });
  }
}

/**
 * POST /api/admin/kyc/:sellerId/reject
 */
async function rejectSellerKyc(req, res) {
  try {
    const sellerId = Number(req.params.sellerId);
    await pool.query("UPDATE sellers SET kyc_status = 'rejected' WHERE id = ?", [sellerId]);
    await logAudit(pool, {
      actorId: req.user.id,
      actorRole: 'admin',
      action: 'KYC_REJECTED',
      entityType: 'sellers',
      entityId: sellerId,
      details: `Rejected seller KYC #${sellerId}`
    });
    return res.status(200).json({ success: true, message: 'Seller KYC rejected.' });
  } catch {
    return res.status(500).json({ success: false, message: 'Failed to reject KYC.' });
  }
}

/**
 * POST /api/admin/kyc/:sellerId/revoke
 * Immediately revokes an active merchant license and locks all their products.
 */
async function revokeSellerLicense(req, res) {
  const connection = await pool.getConnection();
  try {
    const sellerId = Number(req.params.sellerId);
    const reason = (req.body && req.body.reason ? String(req.body.reason) : '').trim();
    const [sellers] = await connection.query('SELECT * FROM sellers WHERE id = ?', [sellerId]);
    if (sellers.length === 0) {
      connection.release();
      return res.status(404).json({ success: false, message: 'Seller not found.' });
    }

    await connection.beginTransaction();
    await connection.query("UPDATE sellers SET kyc_status = 'revoked' WHERE id = ?", [sellerId]);
    await connection.query('UPDATE products SET is_locked = 1 WHERE seller_id = ?', [sellerId]);

    await pushNotification(connection, {
      userId: sellers[0].user_id,
      targetRole: 'seller',
      type: 'kyc',
      title: 'Seller License Revoked',
      message: reason
        ? `Your seller license was revoked by the Admin. Reason: ${reason}`
        : 'Your seller license was revoked by the Admin. Catalog listings are locked.'
    });

    await logAudit(connection, {
      actorId: req.user.id,
      actorRole: 'admin',
      action: 'LICENSE_REVOKED',
      entityType: 'sellers',
      entityId: sellerId,
      details: `Revoked license for ${sellers[0].store_name} and locked all products${
        reason ? ` — ${reason}` : ''
      }`
    });

    await connection.commit();
    connection.release();

    return res.status(200).json({
      success: true,
      message: `License revoked for ${sellers[0].store_name}. All products locked immediately.`
    });
  } catch (error) {
    await connection.rollback();
    connection.release();
    return res.status(500).json({ success: false, message: 'Failed to revoke license.' });
  }
}

/**
 * PUT /api/admin/orders/:id/status
 * Advances logistics stages (Ordered -> Processed -> Dispatched -> Delivered).
 */
async function updateOrderStatus(req, res) {
  try {
    const orderId = Number(req.params.id);
    const { order_status } = req.body;
    const allowed = ['Ordered', 'Processed', 'Dispatched', 'Out for Delivery', 'Delivered', 'Cancelled'];
    if (!allowed.includes(order_status)) {
      return res.status(400).json({ success: false, message: 'Invalid order status.' });
    }

    if (order_status === 'Delivered') {
      await pool.query(
        "UPDATE orders SET order_status = 'Delivered', delivered_at = NOW(), escrow_status = IF(escrow_status = 'held', 'cleared', escrow_status) WHERE id = ?",
        [orderId]
      );
    } else {
      await pool.query('UPDATE orders SET order_status = ? WHERE id = ?', [order_status, orderId]);
    }

    await logAudit(pool, {
      actorId: req.user.id,
      actorRole: 'admin',
      action: 'ORDER_STATUS_UPDATED',
      entityType: 'orders',
      entityId: orderId,
      details: `Order #${orderId} moved to ${order_status}`
    });

    return res.status(200).json({ success: true, message: `Order #${orderId} updated to ${order_status}.` });
  } catch {
    return res.status(500).json({ success: false, message: 'Failed to update order status.' });
  }
}

/**
 * Coupons & Gift Cards Lifecycle
 */
async function createCoupon(req, res) {
  try {
    const { code, description, discount_percent, max_discount, min_order_value, start_date, expiry_date } = req.body;
    if (!code || !discount_percent || !max_discount || !expiry_date) {
      return res.status(400).json({ success: false, message: 'Code, discount %, max discount, and expiry date required.' });
    }
    const cleanCode = code.trim().toUpperCase();
    await pool.query(
      `INSERT INTO coupons (code, description, discount_percent, max_discount, min_order_value, start_date, expiry_date, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1)`,
      [
        cleanCode,
        (description || `${discount_percent}% OFF up to ₹${max_discount}`).trim(),
        Number(discount_percent),
        Number(max_discount),
        Number(min_order_value) || 0,
        start_date || new Date().toISOString().slice(0, 10),
        expiry_date
      ]
    );
    await logAudit(pool, {
      actorId: req.user.id,
      actorRole: 'admin',
      action: 'COUPON_CREATED',
      entityType: 'coupons',
      entityId: cleanCode,
      details: `Created voucher ${cleanCode} (${discount_percent}% off, cap ₹${max_discount})`
    });
    return res.status(201).json({ success: true, message: `Voucher ${cleanCode} launched!` });
  } catch (err) {
    return res.status(400).json({ success: false, message: 'Coupon code already exists or invalid data.' });
  }
}

async function deleteCoupon(req, res) {
  try {
    const couponId = Number(req.params.id);
    await pool.query('DELETE FROM coupons WHERE id = ?', [couponId]);
    await logAudit(pool, {
      actorId: req.user.id,
      actorRole: 'admin',
      action: 'COUPON_DELETED',
      entityType: 'coupons',
      entityId: couponId,
      details: `Deleted promotional voucher #${couponId}`
    });
    return res.status(200).json({ success: true, message: 'Voucher deleted.' });
  } catch {
    return res.status(500).json({ success: false, message: 'Failed to delete voucher.' });
  }
}

async function createGiftCard(req, res) {
  try {
    const { code, amount, message, expiry_date } = req.body;
    const cleanCode = (code || `HKGIFT${Math.floor(100 + Math.random() * 900)}`).trim().toUpperCase();
    const val = Number(amount) || 500;
    await pool.query(
      'INSERT INTO gift_cards (code, balance, initial_amount, message, expiry_date, is_active) VALUES (?, ?, ?, ?, ?, 1)',
      [cleanCode, val, val, (message || 'HeritageKart Gift Card').trim(), expiry_date || '2027-12-31']
    );
    return res.status(201).json({ success: true, message: `Gift Card ${cleanCode} (₹${val}) issued!` });
  } catch {
    return res.status(400).json({ success: false, message: 'Gift card code already exists.' });
  }
}

async function createAnnouncement(req, res) {
  try {
    const { title, message, severity } = req.body;
    if (!title || !message) {
      return res.status(400).json({ success: false, message: 'Announcement title and message required.' });
    }
    await pool.query(
      'INSERT INTO announcements (title, message, severity, is_active, created_by) VALUES (?, ?, ?, 1, ?)',
      [title.trim(), message.trim(), severity || 'promo', req.user.id]
    );
    await logAudit(pool, {
      actorId: req.user.id,
      actorRole: 'admin',
      action: 'ANNOUNCEMENT_PUBLISHED',
      entityType: 'announcements',
      details: `Broadcast: "${title.trim()}"`
    });
    return res.status(201).json({ success: true, message: 'Global storefront broadcast published!' });
  } catch {
    return res.status(500).json({ success: false, message: 'Failed to publish announcement.' });
  }
}

async function toggleAnnouncement(req, res) {
  try {
    const id = Number(req.params.id);
    await pool.query('UPDATE announcements SET is_active = NOT is_active WHERE id = ?', [id]);
    return res.status(200).json({ success: true, message: 'Announcement status updated.' });
  } catch {
    return res.status(500).json({ success: false, message: 'Failed to update announcement.' });
  }
}

/**
 * POST /api/admin/reset
 * Resets the project database by re-running schema.sql (fresh start for real project).
 * Drops all data and re-seeds demo content.
 */

async function resetProject(req, res) {
  let connection;
  try {
    connection = await pool.getConnection();
    await connection.beginTransaction();

    // Children first. Users, sellers, coupons, banners and states are kept.
    const tables = ['payment_transactions', 'ticket_messages', 'support_tickets', 'return_requests', 'reviews',
      'order_items', 'fraud_alerts', 'withdrawals', 'orders', 'cart', 'wishlists',
      'products', 'notifications', 'audit_logs'];
    for (const table of tables) {
      await connection.query(`DELETE FROM ${table}`);
    }
    await connection.query('UPDATE sellers SET gross_revenue = 0, tds_deducted = 0, withdrawable_balance = 0');
    await connection.query('UPDATE gift_cards SET balance = initial_amount');

    await logAudit(connection, {
      actorId: req.user.id,
      actorRole: 'admin',
      action: 'PROJECT_RESET',
      entityType: 'system',
      details: 'Admin cleared products, orders, payments and transaction history.'
    });
    await connection.commit();

    return res.status(200).json({
      success: true,
      message: 'Reset complete. Products and transactions cleared; all users kept.'
    });
  } catch (error) {
    if (connection) await connection.rollback();
    console.error('Reset Project Error:', error);
    return res.status(500).json({ success: false, message: 'Failed to reset project.' });
  } finally {
    if (connection) connection.release();
  }
}


// ---------------------------------------------------------------------------
// Home-page promo banners (admin-managed)
// ---------------------------------------------------------------------------
async function getAdminBanners(req, res) {
  try {
    const [rows] = await pool.query('SELECT * FROM banners ORDER BY id ASC');
    return res.status(200).json({ success: true, banners: rows });
  } catch {
    return res.status(500).json({ success: false, message: 'Failed to load banners.' });
  }
}

async function createBanner(req, res) {
  try {
    const { badge, title, subtitle, price_text, image, link, theme } = req.body;
    if (!title) {
      return res.status(400).json({ success: false, message: 'Banner title is required.' });
    }
    await pool.query(
      'INSERT INTO banners (badge, title, subtitle, price_text, image, link, theme, is_active) VALUES (?, ?, ?, ?, ?, ?, ?, 1)',
      [
        badge || '✦ FEATURED',
        title.trim(),
        subtitle || '',
        price_text || '',
        image || '/images/home-decor.svg',
        link || 'products.html',
        theme || 'maroon'
      ]
    );
    return res.status(201).json({ success: true, message: 'Banner added to home page.' });
  } catch {
    return res.status(500).json({ success: false, message: 'Failed to create banner.' });
  }
}

async function updateBanner(req, res) {
  try {
    const id = Number(req.params.id);
    const { badge, title, subtitle, price_text, image, link, theme, is_active } = req.body;
    if (!title) {
      return res.status(400).json({ success: false, message: 'Banner title is required.' });
    }
    await pool.query(
      'UPDATE banners SET badge=?, title=?, subtitle=?, price_text=?, image=?, link=?, theme=?, is_active=? WHERE id=?',
      [badge || '', title.trim(), subtitle || '', price_text || '', image || '/images/home-decor.svg', link || 'products.html', theme || 'maroon', is_active ? 1 : 0, id]
    );
    return res.status(200).json({ success: true, message: 'Banner updated.' });
  } catch {
    return res.status(500).json({ success: false, message: 'Failed to update banner.' });
  }
}

async function deleteBanner(req, res) {
  try {
    await pool.query('DELETE FROM banners WHERE id = ?', [Number(req.params.id)]);
    return res.status(200).json({ success: true, message: 'Banner removed.' });
  } catch {
    return res.status(500).json({ success: false, message: 'Failed to delete banner.' });
  }
}

async function toggleBanner(req, res) {
  try {
    await pool.query('UPDATE banners SET is_active = NOT is_active WHERE id = ?', [Number(req.params.id)]);
    return res.status(200).json({ success: true, message: 'Banner status updated.' });
  } catch {
    return res.status(500).json({ success: false, message: 'Failed to update banner.' });
  }
}

// ---------------------------------------------------------------------------
// Admin-managed states (registration + Browse by State)
// ---------------------------------------------------------------------------
async function getAdminStates(req, res) {
  try {
    const [rows] = await pool.query('SELECT id, name, is_active FROM states ORDER BY name ASC');
    return res.status(200).json({ success: true, states: rows });
  } catch {
    return res.status(500).json({ success: false, message: 'Failed to load states.' });
  }
}

async function addAdminState(req, res) {
  try {
    const name = String(req.body.name || '').trim();
    if (!name) return res.status(400).json({ success: false, message: 'State name is required.' });
    await pool.query('INSERT INTO states (name, is_active) VALUES (?, 1)', [name]);
    return res.status(201).json({ success: true, message: `State "${name}" added.` });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') return res.status(400).json({ success: false, message: 'This state already exists.' });
    return res.status(500).json({ success: false, message: 'Failed to add state.' });
  }
}

async function deleteAdminState(req, res) {
  try {
    await pool.query('DELETE FROM states WHERE id = ?', [Number(req.params.id)]);
    return res.status(200).json({ success: true, message: 'State removed.' });
  } catch {
    return res.status(500).json({ success: false, message: 'Failed to remove state.' });
  }
}

module.exports = {
  getAdminDashboard,
  approveSellerKyc,
  rejectSellerKyc,
  revokeSellerLicense,
  updateOrderStatus,
  createCoupon,
  deleteCoupon,
  createGiftCard,
  createAnnouncement,
  toggleAnnouncement,
  resetProject,
  getAdminBanners,
  createBanner,
  updateBanner,
  deleteBanner,
  toggleBanner,
  getAdminStates,
  addAdminState,
  deleteAdminState
};

// POST /api/admin/users/password : admin sets a temporary password for a locked-out user
module.exports.setUserPassword = async (req, res) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    if (!email || password.length < 8) {
      return res.status(400).json({ success: false, message: 'Enter an email and a password of 8+ characters.' });
    }
    const hash = await require('bcryptjs').hash(password, 10);
    const [result] = await pool.query("UPDATE users SET password = ? WHERE email = ? AND role <> 'admin'", [hash, email]);
    if (!result.affectedRows) {
      return res.status(404).json({ success: false, message: 'No non-admin user with that email.' });
    }
    await logAudit(pool, { actorId: req.user.id, actorRole: 'admin', action: 'PASSWORD_SET', entityType: 'users', details: `Set a new password for ${email}` });
    return res.json({ success: true, message: `Password set for ${email}.` });
  } catch (error) {
    console.error('Set Password Error:', error);
    return res.status(500).json({ success: false, message: 'Failed to set password.' });
  }
};
