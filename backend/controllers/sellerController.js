// ============================================================================
// Enterprise Seller / Artisan Controller (sellerController.js)
// Enforces:
//   - View-Only Mode when kyc_status !== 'verified' (cannot publish products or
//     unlock Official Licensed Artisan Certificate)
//   - Geographic Origin Lock (products must match seller.registered_state)
//   - Exclusive NEW Badge Engine (only newest product per seller has NEW=1)
//   - Automatic Field Audit Dispatch on KYC submission
//   - Order processing & automatic Support Ticket escalation on Cancellation
//   - Return accept/reject with automatic Support Ticket escalation
//   - 30-day escrow cooling + ₹1,000 minimum + 1% TDS withdrawal compliance
// ============================================================================

const { pool } = require('../config/db');
const { logAudit, pushNotification } = require('../utils/auditHelper');
const path = require('path');
const fs = require('fs');

async function getSellerRecord(userId) {
  const [rows] = await pool.query('SELECT * FROM sellers WHERE user_id = ?', [userId]);
  return rows[0] || null;
}

/**
 * GET /api/seller/dashboard
 */
async function getSellerDashboard(req, res) {
  try {
    const seller = await getSellerRecord(req.user.id);
    if (!seller) {
      return res.status(404).json({ success: false, message: 'Seller profile not initialized.' });
    }

    const [products] = await pool.query(
      'SELECT * FROM products WHERE seller_id = ? ORDER BY id DESC',
      [seller.id]
    );

    // Orders containing items belonging to this seller
    const [orders] = await pool.query(
      `SELECT DISTINCT o.id, o.order_code, o.tracking_number, o.total_amount,
              o.payment_method, o.shipping_address, o.order_status,
              o.seller_fulfillment_status, o.cancellation_reason, o.escrow_status,
              o.created_at, u.name AS buyer_name
       FROM orders o
       INNER JOIN order_items oi ON oi.order_id = o.id
       INNER JOIN users u ON o.user_id = u.id
       WHERE oi.seller_id = ?
       ORDER BY o.created_at DESC`,
      [seller.id]
    );

    if (orders.length > 0) {
      const orderIds = orders.map((o) => o.id);
      const [items] = await pool.query(
        'SELECT * FROM order_items WHERE order_id IN (?) AND seller_id = ?',
        [orderIds, seller.id]
      );
      orders.forEach((o) => {
        o.items = items.filter((i) => i.order_id === o.id);
      });
    }

    const [returns] = await pool.query(
      `SELECT rr.*, o.order_code, p.name AS product_name, p.image AS product_image, u.name AS buyer_name
       FROM return_requests rr
       INNER JOIN orders o ON rr.order_id = o.id
       INNER JOIN products p ON rr.product_id = p.id
       INNER JOIN users u ON rr.buyer_id = u.id
       WHERE rr.seller_id = ?
       ORDER BY rr.created_at DESC`,
      [seller.id]
    );

    const [withdrawals] = await pool.query(
      'SELECT * FROM withdrawals WHERE seller_id = ? ORDER BY created_at DESC',
      [seller.id]
    );

    // Compute oldest delivered order age in days to display 30-day cooling readiness
    const [[ageRow]] = await pool.query(
      `SELECT COALESCE(MAX(DATEDIFF(NOW(), o.delivered_at)), 0) AS max_age_days
       FROM orders o
       INNER JOIN order_items oi ON oi.order_id = o.id
       WHERE oi.seller_id = ? AND o.order_status = 'Delivered' AND o.delivered_at IS NOT NULL`,
      [seller.id]
    );

    return res.status(200).json({
      success: true,
      seller,
      certificate: seller.kyc_status === 'verified'
        ? {
          license_number: seller.license_number,
          store_name: seller.store_name,
          artisan_name: seller.artisan_name,
          registered_state: seller.registered_state,
          verified_at: seller.verified_at
        }
        : null,
      products,
      orders,
      returns,
      withdrawals,
      coolingDaysElapsed: Number(ageRow.max_age_days || 0)
    });
  } catch (error) {
    console.error('Seller Dashboard Error:', error);
    return res.status(500).json({ success: false, message: 'Failed to load Seller Portal.' });
  }
}

/**
 * POST /api/seller/kyc
 * Submits KYC credentials and automatically dispatches a pending_inspection
 * task into the Field Verification Officer queue.
 */
async function submitKyc(req, res) {
  const connection = await pool.getConnection();
  try {
    const seller = await getSellerRecord(req.user.id);
    if (!seller) {
      connection.release();
      return res.status(404).json({ success: false, message: 'Seller profile not found.' });
    }

    const {
      artisan_name,
      store_name,
      craft_discipline,
      pehchan_id,
      gstin,
      workshop_address,
      doc_proofs
    } = req.body;

    // KYC is locked while under review, once approved, or after revocation
    if (['pending_verification', 'verified', 'revoked'].includes(seller.kyc_status)) {
      connection.release();
      return res.status(403).json({ success: false, message: 'KYC is locked and cannot be edited.' });
    }

    if (!artisan_name || !store_name || !pehchan_id || !gstin || !workshop_address) {
      connection.release();
      return res.status(400).json({
        success: false,
        message: 'Please provide Artisan Name, Store Name, Pehchan ID, GSTIN, and Workshop Address.'
      });
    }

    if (!Array.isArray(doc_proofs) || doc_proofs.length === 0) {
      connection.release();
      return res.status(400).json({
        success: false,
        message: 'Please upload at least one image proof (Pehchan card or workshop photo).'
      });
    }

    await connection.beginTransaction();

    await connection.query(
      `UPDATE sellers
       SET artisan_name = ?, store_name = ?, craft_discipline = ?,
           pehchan_id = ?, gstin = ?,
           workshop_address = ?, doc_proofs_json = ?, kyc_status = 'pending_verification'
       WHERE id = ?`,
      [
        artisan_name.trim(),
        store_name.trim(),
        (craft_discipline || seller.craft_discipline).trim(),
        pehchan_id.trim(),
        gstin.trim().toUpperCase(),
        workshop_address.trim(),
        JSON.stringify(doc_proofs),
        seller.id
      ]
    );

    await pushNotification(connection, {
      targetRole: 'admin',
      type: 'kyc',
      title: `New Seller KYC Proof Submitted: ${store_name.trim()}`,
      message: `${artisan_name.trim()} (${seller.registered_state}) uploaded ${doc_proofs.length} verification proof image(s) for Admin review.`
    });

    await logAudit(connection, {
      actorId: req.user.id,
      actorRole: 'seller',
      action: 'KYC_SUBMITTED',
      entityType: 'sellers',
      entityId: seller.id,
      details: `Submitted KYC with ${doc_proofs.length} image proof(s) directly for Admin approval`
    });

    await connection.commit();
    connection.release();

    return res.status(200).json({
      success: true,
      message: 'KYC and image proofs submitted! Admin will review your documents shortly.'
    });
  } catch (error) {
    await connection.rollback();
    connection.release();
    console.error('Submit KYC Error:', error);
    return res.status(500).json({ success: false, message: 'Failed to submit KYC.' });
  }
}

/**
 * POST /api/seller/upload-image
 * Saves the uploaded image in the database and returns its short /media URL.
 */
async function uploadSellerImage(req, res) {
  try {
    if (!req.file || !req.file.buffer) {
      return res.status(400).json({ success: false, message: 'No image file provided.' });
    }
    const imageUrl = await require('../utils/mediaStore').saveFile(req.file);
    return res.status(200).json({ success: true, imageUrl, message: 'Image uploaded successfully.' });
  } catch (error) {
    console.error('Upload Seller Image Error:', error);
    return res.status(500).json({ success: false, message: 'Failed to upload image.' });
  }
}

/**
 * POST /api/seller/products
 * Enforces:
 *   1. Verified KYC Gate (unverified/revoked sellers are View-Only)
 *   2. Geographic Origin Lock (state === seller.registered_state)
 *   3. Exclusive NEW Badge Engine (clears flag from seller's older products)
 */
async function createSellerProduct(req, res) {
  const connection = await pool.getConnection();
  try {
    const seller = await getSellerRecord(req.user.id);
    if (!seller) {
      connection.release();
      return res.status(404).json({ success: false, message: 'Seller profile not found.' });
    }

    if (seller.kyc_status !== 'verified') {
      connection.release();
      return res.status(403).json({
        success: false,
        message: 'View-Only Mode: Complete your field inspection and Admin KYC approval before publishing products.'
      });
    }

    const {
      name,
      description,
      mrp,
      price,
      stock,
      image,
      state,
      category,
      heritage_story,
      dispatch_hours,
      dispatch_minutes
    } = req.body;

    if (!name || !description || !mrp || !price || stock === undefined || !state || !category || !heritage_story) {
      connection.release();
      return res.status(400).json({ success: false, message: 'All product fields are required.' });
    }

    // Geographic Origin Lock
    if (state.trim().toLowerCase() !== seller.registered_state.trim().toLowerCase()) {
      connection.release();
      return res.status(403).json({
        success: false,
        message: `Geographic Origin Lock: You are registered in ${seller.registered_state}. Cross-state listings (${state}) are blocked.`
      });
    }

    if (Number(price) > Number(mrp)) {
      connection.release();
      return res.status(400).json({ success: false, message: 'Selling price cannot exceed MRP.' });
    }

    await connection.beginTransaction();

    // Exclusive NEW Badge Engine: strip NEW flag from all older items of this seller
    await connection.query('UPDATE products SET is_new_for_seller = 0 WHERE seller_id = ?', [seller.id]);

    const authCode = `${seller.license_number || 'HK-' + seller.id}-P${Date.now().toString(36).toUpperCase()}`;
    const [prodRes] = await connection.query(
      `INSERT INTO products
       (seller_id, name, description, mrp, price, stock, image, state, category,
        artisan_name, heritage_story, dispatch_hours, dispatch_minutes, gi_certificate_code, is_new_for_seller, is_locked)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0)`,
      [
        seller.id,
        name.trim(),
        description.trim(),
        Number(mrp),
        Number(price),
        Number(stock),
        image || '/images/home-decor.svg',
        seller.registered_state,
        category.trim(),
        seller.artisan_name,
        heritage_story.trim(),
        Number(dispatch_hours) || 24,
        Number(dispatch_minutes) || 0,
        authCode
      ]
    );

    await logAudit(connection, {
      actorId: req.user.id,
      actorRole: 'seller',
      action: 'PRODUCT_PUBLISHED',
      entityType: 'products',
      entityId: prodRes.insertId,
      details: `Published "${name.trim()}" in ${seller.registered_state} with Exclusive NEW badge`
    });

    await connection.commit();
    connection.release();

    return res.status(201).json({
      success: true,
      message: 'Product published live!',
      productId: prodRes.insertId
    });
  } catch (error) {
    await connection.rollback();
    connection.release();
    console.error('Create Seller Product Error:', error);
    return res.status(500).json({ success: false, message: 'Failed to publish product.' });
  }
}

/**
 * PUT /api/seller/products/:id
 */
async function updateSellerProduct(req, res) {
  try {
    const seller = await getSellerRecord(req.user.id);
    if (!seller || seller.kyc_status !== 'verified') {
      return res.status(403).json({ success: false, message: 'Verified seller status required to edit inventory.' });
    }

    const productId = Number(req.params.id);
    const { mrp, price, stock, dispatch_hours, dispatch_minutes, state } = req.body;
    const category = String(req.body.category || '').trim().slice(0, 60) || null;
    // Only accept photos that came through our own upload
    const image = /^\/media\/[a-f0-9]{32}$/.test(req.body.image || '') ? req.body.image : null;

    if (state && state.trim().toLowerCase() !== seller.registered_state.trim().toLowerCase()) {
      return res.status(403).json({
        success: false,
        message: `Geographic Origin Lock: State must remain ${seller.registered_state}.`
      });
    }

    const [result] = await pool.query(
      `UPDATE products
       SET mrp = COALESCE(?, mrp),
           price = COALESCE(?, price),
           stock = COALESCE(?, stock),
           dispatch_hours = COALESCE(?, dispatch_hours),
           dispatch_minutes = COALESCE(?, dispatch_minutes),
           category = COALESCE(?, category),
           image = COALESCE(?, image)
       WHERE id = ? AND seller_id = ?`,
      [
        mrp !== undefined ? Number(mrp) : null,
        price !== undefined ? Number(price) : null,
        stock !== undefined ? Number(stock) : null,
        dispatch_hours !== undefined ? Number(dispatch_hours) : null,
        dispatch_minutes !== undefined ? Number(dispatch_minutes) : null,
        category,
        image,
        productId,
        seller.id
      ]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({ success: false, message: 'Product not found in your store.' });
    }

    return res.status(200).json({ success: true, message: 'Inventory, pricing & dispatch cutoff synced live!' });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to update product.' });
  }
}

/**
 * DELETE /api/seller/products/:id
 */
async function deleteSellerProduct(req, res) {
  try {
    const seller = await getSellerRecord(req.user.id);
    if (!seller) return res.status(404).json({ success: false, message: 'Seller not found.' });

    const [result] = await pool.query('DELETE FROM products WHERE id = ? AND seller_id = ?', [
      Number(req.params.id),
      seller.id
    ]);
    if (result.affectedRows === 0) {
      return res.status(404).json({ success: false, message: 'Product not found.' });
    }
    return res.status(200).json({ success: true, message: 'Product removed from your catalog.' });
  } catch {
    return res.status(400).json({ success: false, message: 'Cannot delete product linked to active orders.' });
  }
}

/**
 * POST /api/seller/orders/:orderId/process
 */
async function processSellerOrder(req, res) {
  try {
    const seller = await getSellerRecord(req.user.id);
    const orderId = Number(req.params.orderId);

    const [check] = await pool.query(
      `SELECT o.id, o.user_id, o.order_code, o.order_status
       FROM orders o
       INNER JOIN order_items oi ON oi.order_id = o.id
       WHERE o.id = ? AND oi.seller_id = ?
       LIMIT 1`,
      [orderId, seller.id]
    );
    if (check.length === 0) {
      return res.status(404).json({ success: false, message: 'Order not found for your guild.' });
    }

    await pool.query(
      "UPDATE orders SET seller_fulfillment_status = 'processed', order_status = 'Processed' WHERE id = ?",
      [orderId]
    );

    await pushNotification(pool, {
      userId: check[0].user_id,
      targetRole: 'buyer',
      type: 'order',
      title: `Order Processed (${check[0].order_code})`,
      message: `${seller.store_name} has packed your handcrafted order and scheduled pickup.`
    });

    return res.status(200).json({ success: true, message: `Order ${check[0].order_code} marked as Processed.` });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to process order.' });
  }
}

/**
 * POST /api/seller/orders/:orderId/cancel
 * Cancels order with mandatory reason and auto-creates a high-priority
 * order_cancellation ticket in Customer Support!
 */
async function cancelSellerOrder(req, res) {
  const connection = await pool.getConnection();
  try {
    const seller = await getSellerRecord(req.user.id);
    const orderId = Number(req.params.orderId);
    const reason = (req.body.reason || '').trim();

    if (reason.length < 5) {
      connection.release();
      return res.status(400).json({ success: false, message: 'Cancellation reason is mandatory.' });
    }

    const [check] = await connection.query(
      `SELECT o.id, o.user_id, o.order_code, o.total_amount
       FROM orders o
       INNER JOIN order_items oi ON oi.order_id = o.id
       WHERE o.id = ? AND oi.seller_id = ?
       LIMIT 1`,
      [orderId, seller.id]
    );
    if (check.length === 0) {
      connection.release();
      return res.status(404).json({ success: false, message: 'Order not found for your store.' });
    }

    const order = check[0];
    await connection.beginTransaction();

    const [cancelled] = await connection.query(
      "UPDATE orders SET order_status = 'Cancelled', seller_fulfillment_status = 'cancelled', cancellation_reason = ? WHERE id = ? AND order_status IN ('Ordered', 'Processed')",
      [reason, orderId]
    );
    if (!cancelled.affectedRows) {
      await connection.rollback();
      connection.release();
      return res.status(400).json({ success: false, message: 'This order can no longer be cancelled.' });
    }
    await require('../utils/ledger').reverseSellerEarnings(connection, orderId);

    const ticketNumber = `TKT-CXL-${Math.floor(1000 + Math.random() * 9000)}`;
    const [tktRes] = await connection.query(
      `INSERT INTO support_tickets (ticket_number, user_id, source_role, category, priority, order_id, subject, status, refund_amount)
       VALUES (?, ?, 'buyer', 'order_cancellation', 'high', ?, ?, 'open', ?)`,
      [
        ticketNumber,
        order.user_id,
        orderId,
        `Auto-Escalation: Seller cancelled Order ${order.order_code}`,
        order.total_amount
      ]
    );

    await connection.query(
      `INSERT INTO ticket_messages (ticket_id, sender_role, sender_name, message)
       VALUES (?, 'system', 'Escrow Automation', ?)`,
      [
        tktRes.insertId,
        `Seller (${seller.store_name}) cancelled Order ${order.order_code}. Reason: "${reason}". Escrow refund review prioritized.`
      ]
    );

    await pushNotification(connection, {
      userId: order.user_id,
      targetRole: 'buyer',
      type: 'ticket',
      title: `Order Cancelled & Support Ticket Opened (${ticketNumber})`,
      message: `Seller cancelled ${order.order_code}. Support Desk has opened ${ticketNumber} to refund your escrow payment.`
    });

    await logAudit(connection, {
      actorId: req.user.id,
      actorRole: 'seller',
      action: 'ORDER_CANCELLED_ESCALATED',
      entityType: 'orders',
      entityId: orderId,
      details: `Cancelled ${order.order_code}; auto-created high-priority ticket ${ticketNumber}`
    });

    await connection.commit();
    connection.release();

    return res.status(200).json({
      success: true,
      message: `Order cancelled. Support ticket ${ticketNumber} automatically opened for buyer resolution.`
    });
  } catch (error) {
    await connection.rollback();
    connection.release();
    return res.status(500).json({ success: false, message: 'Failed to cancel order.' });
  }
}

/**
 * POST /api/seller/returns/:returnId/decision
 * Decision: 'accept' or 'reject_escalated' (auto-opens high-priority return_dispute ticket).
 */
async function handleReturnRequest(req, res) {
  const connection = await pool.getConnection();
  try {
    const seller = await getSellerRecord(req.user.id);
    const returnId = Number(req.params.returnId);
    const { decision, rejectionReason } = req.body;

    const [rows] = await connection.query(
      `SELECT rr.*, o.order_code
       FROM return_requests rr
       INNER JOIN orders o ON rr.order_id = o.id
       WHERE rr.id = ? AND rr.seller_id = ?`,
      [returnId, seller.id]
    );
    if (rows.length === 0) {
      connection.release();
      return res.status(404).json({ success: false, message: 'Return request not found.' });
    }
    const ret = rows[0];

    await connection.beginTransaction();

    if (decision === 'accept') {
      await connection.query("UPDATE return_requests SET status = 'accepted' WHERE id = ?", [returnId]);
      await connection.query("UPDATE orders SET escrow_status = 'refunded' WHERE id = ?", [ret.order_id]);

      await pushNotification(connection, {
        userId: ret.buyer_id,
        targetRole: 'buyer',
        type: 'return',
        title: `Return Accepted (${ret.order_code})`,
        message: `${seller.store_name} approved reverse pickup and escrow refund of ₹${Number(ret.refund_amount).toLocaleString('en-IN')}.`
      });

      await connection.commit();
      connection.release();
      return res.status(200).json({ success: true, message: 'Return accepted and escrow refund authorized.' });
    }

    if (decision === 'reject_escalated') {
      if (!rejectionReason || rejectionReason.trim().length < 5) {
        await connection.rollback();
        connection.release();
        return res.status(400).json({ success: false, message: 'Please provide a clear rejection reason.' });
      }

      const ticketNumber = `TKT-RET-${Math.floor(1000 + Math.random() * 9000)}`;
      const [tktRes] = await connection.query(
        `INSERT INTO support_tickets (ticket_number, user_id, source_role, category, priority, order_id, subject, status, refund_amount)
         VALUES (?, ?, 'buyer', 'return_dispute', 'high', ?, ?, 'open', ?)`,
        [
          ticketNumber,
          ret.buyer_id,
          ret.order_id,
          `Return Dispute Escalation: ${ret.order_code}`,
          ret.refund_amount
        ]
      );

      await connection.query(
        `INSERT INTO ticket_messages (ticket_id, sender_role, sender_name, message)
         VALUES (?, 'system', 'Reverse Logistics Bot', ?)`,
        [
          tktRes.insertId,
          `Seller rejected return on ${ret.order_code}. Seller Reason: "${rejectionReason.trim()}". Escalated for Support & FinOps arbitration.`
        ]
      );

      await connection.query(
        "UPDATE return_requests SET status = 'rejected_escalated', rejection_reason = ?, escalation_ticket_id = ? WHERE id = ?",
        [rejectionReason.trim(), tktRes.insertId, returnId]
      );

      await connection.commit();
      connection.release();
      return res.status(200).json({
        success: true,
        message: `Return rejected & auto-escalated to Customer Support (${ticketNumber}).`
      });
    }

    await connection.rollback();
    connection.release();
    return res.status(400).json({ success: false, message: 'Invalid return decision.' });
  } catch (error) {
    await connection.rollback();
    connection.release();
    return res.status(500).json({ success: false, message: 'Failed to process return decision.' });
  }
}

/**
 * POST /api/seller/withdrawals
 * Enforces ₹1,000 minimum, sufficient balance, 30-day post-delivery cooling,
 * and deducts 1% TDS before entering the 4-step Cash Transit Tracker.
 */
async function requestWithdrawal(req, res) {
  const connection = await pool.getConnection();
  try {
    const seller = await getSellerRecord(req.user.id);
    const amount = Number(req.body.amount);

    if (!seller || seller.kyc_status !== 'verified') {
      connection.release();
      return res.status(403).json({ success: false, message: 'Verified seller status required for withdrawals.' });
    }
    if (Number.isNaN(amount) || amount < 1000) {
      connection.release();
      return res.status(400).json({ success: false, message: 'Minimum payout threshold is ₹1,000.' });
    }
    if (amount > Number(seller.withdrawable_balance)) {
      connection.release();
      return res.status(400).json({
        success: false,
        message: `Insufficient escrow balance. Available: ₹${Number(seller.withdrawable_balance).toLocaleString('en-IN')}.`
      });
    }

    // Check 30-day post-delivery cooling gate
    const [[ageRow]] = await connection.query(
      `SELECT COALESCE(MAX(DATEDIFF(NOW(), o.delivered_at)), 0) AS max_age_days
       FROM orders o
       INNER JOIN order_items oi ON oi.order_id = o.id
       WHERE oi.seller_id = ? AND o.order_status = 'Delivered' AND o.delivered_at IS NOT NULL`,
      [seller.id]
    );
    const elapsedDays = Number(ageRow.max_age_days || 0);
    if (elapsedDays < 30) {
      connection.release();
      return res.status(403).json({
        success: false,
        message: `30-Day Escrow Cooling Gate: Only ${elapsedDays}/30 days elapsed since delivery. Payout unlocks at 30 days.`
      });
    }

    await connection.beginTransaction();

    const tds = Number((amount * 0.01).toFixed(2));
    const netPayout = Number((amount - tds).toFixed(2));
    const bankLabel = `Bank ••••${seller.bank_account_last4} (${seller.bank_ifsc})`;

    await connection.query(
      'UPDATE sellers SET withdrawable_balance = withdrawable_balance - ? WHERE id = ?',
      [amount, seller.id]
    );

    const [wRes] = await connection.query(
      `INSERT INTO withdrawals (seller_id, amount, tds_amount, net_payout, bank_account_label, transaction_age_days, status, transit_stage)
       VALUES (?, ?, ?, ?, ?, ?, 'requested', 1)`,
      [seller.id, amount, tds, netPayout, bankLabel, elapsedDays]
    );

    await pushNotification(connection, {
      targetRole: 'finops',
      type: 'payout',
      title: `Withdrawal Request: ₹${amount.toLocaleString('en-IN')}`,
      message: `${seller.store_name} requested payout (Net: ₹${netPayout}, 1% TDS: ₹${tds}, Age: ${elapsedDays} days).`
    });

    await logAudit(connection, {
      actorId: req.user.id,
      actorRole: 'seller',
      action: 'WITHDRAWAL_REQUESTED',
      entityType: 'withdrawals',
      entityId: wRes.insertId,
      details: `Requested ₹${amount} payout (${elapsedDays} days cooled, 1% TDS ₹${tds})`
    });

    await connection.commit();
    connection.release();

    return res.status(201).json({
      success: true,
      message: `Withdrawal request submitted! Net ₹${netPayout.toLocaleString('en-IN')} queued for FinOps RTGS/NEFT handover.`
    });
  } catch (error) {
    await connection.rollback();
    connection.release();
    return res.status(500).json({ success: false, message: 'Failed to request withdrawal.' });
  }
}

module.exports = {
  getSellerDashboard,
  submitKyc,
  uploadSellerImage,
  createSellerProduct,
  updateSellerProduct,
  deleteSellerProduct,
  processSellerOrder,
  cancelSellerOrder,
  handleReturnRequest,
  requestWithdrawal
};
