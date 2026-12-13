const { salePrice } = require('../utils/sale');
// ============================================================================
// Enterprise Buyer Orders, Escrow, Invoices & Returns Controller (orderController.js)
// Strictly accessible to authenticated Buyers. Handles Cart & Direct Buy
// checkout, AML (> ₹20,000) & fraud risk screening, delivered Tax Invoices &
// Authenticity Certificates, buyer return requests, wishlist, and ledger.
// ============================================================================

const { pool } = require('../config/db');
const { evaluateCoupon } = require('./cartController');
const { logAudit, pushNotification } = require('../utils/auditHelper');

/**
 * POST /api/orders
 * Supports Cart Checkout OR Direct Buy ({ directItem: { productId, quantity } }).
 */
async function placeOrder(req, res) {
  const connection = await pool.getConnection();
  try {
    const {
      shippingAddress,
      billingAddress,
      paymentMethod,
      couponCode,
      giftCardCode,
      cardBin,
      directItem
    } = req.body;

    if (!shippingAddress || shippingAddress.trim().length < 5) {
      connection.release();
      return res.status(400).json({ success: false, message: 'Complete shipping address is required.' });
    }

    const allowedPayments = ['Cash on Delivery', 'UPI', 'Card'];
    if (!allowedPayments.includes(paymentMethod)) {
      connection.release();
      return res.status(400).json({ success: false, message: 'Select Cash on Delivery, UPI, or Card.' });
    }

    await connection.beginTransaction();

    let orderLineItems = [];
    let isDirectBuy = false;

    if (directItem && directItem.productId) {
      isDirectBuy = true;
      const qty = Math.max(1, Number(directItem.quantity) || 1);
      const [prodRows] = await connection.query(
        `SELECT p.id AS product_id, p.seller_id, p.name, ${salePrice()} AS price, p.stock
         FROM products p
         INNER JOIN sellers s ON p.seller_id = s.id
         WHERE p.id = ? AND p.is_locked = 0 AND s.kyc_status = 'verified'
         FOR UPDATE`,
        [Number(directItem.productId)]
      );
      if (prodRows.length === 0) {
        await connection.rollback();
        connection.release();
        return res.status(404).json({ success: false, message: 'Product unavailable for Direct Buy.' });
      }
      orderLineItems = [{ ...prodRows[0], quantity: qty }];
    } else {
      const [cartRows] = await connection.query(
        `SELECT c.product_id, c.quantity, p.seller_id, p.name, ${salePrice()} AS price, p.stock
         FROM cart c
         INNER JOIN products p ON c.product_id = p.id
         INNER JOIN sellers s ON p.seller_id = s.id
         WHERE c.user_id = ? AND p.is_locked = 0 AND s.kyc_status = 'verified'
         FOR UPDATE`,
        [req.user.id]
      );
      orderLineItems = cartRows;
    }

    if (orderLineItems.length === 0) {
      await connection.rollback();
      connection.release();
      return res.status(400).json({ success: false, message: 'No items to check out.' });
    }

    let subtotal = 0;
    for (const item of orderLineItems) {
      if (item.stock < item.quantity) {
        await connection.rollback();
        connection.release();
        return res.status(400).json({
          success: false,
          message: `Insufficient stock for "${item.name}". Available: ${item.stock}.`
        });
      }
      subtotal += Number(item.price) * Number(item.quantity);
    }
    subtotal = Number(subtotal.toFixed(2));

    // Apply promotional coupon if submitted
    let discountAmount = 0;
    let appliedCoupon = null;
    if (couponCode && couponCode.trim() !== '') {
      const evalRes = await evaluateCoupon(couponCode, subtotal);
      discountAmount = evalRes.discountAmount;
      appliedCoupon = evalRes.coupon.code;
    }

    // Shipping rule: free >= ₹1,999 subtotal, else ₹150
    const deliveryFee = subtotal >= 1999 ? 0 : 150;
    let preGiftTotal = Math.max(0, subtotal - discountAmount + deliveryFee);

    // Apply Gift Card if submitted
    let giftCardUsed = 0;
    if (giftCardCode && giftCardCode.trim() !== '') {
      const cleanGc = giftCardCode.trim().toUpperCase();
      const [gcRows] = await connection.query(
        'SELECT * FROM gift_cards WHERE code = ? AND is_active = 1 FOR UPDATE',
        [cleanGc]
      );
      if (gcRows.length === 0 || Number(gcRows[0].balance) <= 0) {
        await connection.rollback();
        connection.release();
        return res.status(400).json({ success: false, message: 'Invalid or depleted gift card code.' });
      }
      giftCardUsed = Number(Math.min(Number(gcRows[0].balance), preGiftTotal).toFixed(2));
      await connection.query(
        'UPDATE gift_cards SET balance = balance - ? WHERE id = ?',
        [giftCardUsed, gcRows[0].id]
      );
    }

    const finalTotal = Number((preGiftTotal - giftCardUsed).toFixed(2));
    const finalBilling = (billingAddress && billingAddress.trim().length >= 5)
      ? billingAddress.trim()
      : shippingAddress.trim();

    // Risk & AML Screening
    const isAmlFlagged = finalTotal > 20000 ? 1 : 0;
    const addressMismatch = finalBilling.toLowerCase() !== shippingAddress.trim().toLowerCase();
    const isSuspicious = isAmlFlagged || addressMismatch;
    const escrowStatus = isSuspicious ? 'quarantined' : 'held';

    const randomCode = Math.floor(1000 + Math.random() * 9000);
    const orderCode = `HK-2026-${randomCode}${Date.now().toString().slice(-2)}`;
    const trackingNumber = `TRK-IND-${Math.floor(100000 + Math.random() * 900000)}`;
    const paymentPrefix = paymentMethod === 'UPI' ? 'PAY-UPI' : paymentMethod === 'Card' ? 'PAY-CRD' : 'PAY-COD';
    const paymentId = `${paymentPrefix}-${Math.floor(100000 + Math.random() * 900000)}`;

    const [orderRes] = await connection.query(
      `INSERT INTO orders
       (order_code, tracking_number, user_id, subtotal, discount_amount, gift_card_used,
        delivery_fee, total_amount, coupon_code, payment_id, payment_method, shipping_address,
        billing_address, order_status, seller_fulfillment_status, escrow_status, aml_flagged)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Ordered', 'new', ?, ?)`,
      [
        orderCode, trackingNumber, req.user.id, subtotal, discountAmount, giftCardUsed,
        deliveryFee, finalTotal, appliedCoupon, paymentId, paymentMethod, shippingAddress.trim(),
        finalBilling, escrowStatus, isAmlFlagged
      ]
    );

    const newOrderId = orderRes.insertId;

    // Insert order items, decrement stock, and credit seller escrow ledger (minus 1% TDS)
    for (const item of orderLineItems) {
      const lineTotal = Number(item.price) * Number(item.quantity);
      const tds = Number((lineTotal * 0.01).toFixed(2));
      const netSeller = Number((lineTotal - tds).toFixed(2));

      await connection.query(
        'INSERT INTO order_items (order_id, product_id, seller_id, product_name, quantity, price) VALUES (?, ?, ?, ?, ?, ?)',
        [newOrderId, item.product_id, item.seller_id, item.name, item.quantity, item.price]
      );
      await connection.query('UPDATE products SET stock = stock - ? WHERE id = ?', [item.quantity, item.product_id]);
      await connection.query(
        `UPDATE sellers
         SET gross_revenue = gross_revenue + ?,
             tds_deducted = tds_deducted + ?,
             withdrawable_balance = withdrawable_balance + ?
         WHERE id = ?`,
        [lineTotal, tds, netSeller, item.seller_id]
      );
    }

    // Create FinOps Fraud/AML alert if triggered
    if (isSuspicious) {
      const riskScore = isAmlFlagged && addressMismatch ? 88 : isAmlFlagged ? 76 : 64;
      const severity = riskScore >= 80 ? 'high' : 'medium';
      const reason = isAmlFlagged && addressMismatch
        ? 'high_value_aml_order & address_name_mismatch'
        : isAmlFlagged
          ? 'high_value_aml_order (> ₹20,000)'
          : 'address_name_mismatch';

      await connection.query(
        `INSERT INTO fraud_alerts
         (order_id, user_id, risk_score, severity, trigger_reason, card_bin, ip_address, ip_location, billing_address, shipping_address, enforcement_status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'flagged')`,
        [
          newOrderId,
          req.user.id,
          riskScore,
          severity,
          reason,
          cardBin || (paymentMethod === 'Card' ? '453201 (Demo Card)' : 'N/A (' + paymentMethod + ')'),
          req.ip || '127.0.0.1',
          'India Gateway Node',
          finalBilling,
          shippingAddress.trim()
        ]
      );

      await pushNotification(connection, {
        targetRole: 'finops',
        type: 'risk',
        title: `Escrow Alert: ${orderCode}`,
        message: `Order ₹${finalTotal.toLocaleString('en-IN')} quarantined (${reason}).`
      });
    }

    if (!isDirectBuy) {
      await connection.query('DELETE FROM cart WHERE user_id = ?', [req.user.id]);
    }

    await pushNotification(connection, {
      userId: req.user.id,
      targetRole: 'buyer',
      type: 'order',
      title: `Order Confirmed (${orderCode})`,
      message: `Payment captured into escrow (${paymentId}). Tracking: ${trackingNumber}.`
    });

    await logAudit(connection, {
      actorId: req.user.id,
      actorRole: 'buyer',
      action: 'ORDER_PLACED',
      entityType: 'orders',
      entityId: newOrderId,
      details: `Order ${orderCode} placed for ₹${finalTotal} via ${paymentMethod}`
    });

    if (paymentMethod !== 'Cash on Delivery') {
      await require('../utils/auditHelper').recordPayment(connection, {
        user: req.user, amount: finalTotal, method: paymentMethod, status: 'SUCCESS', reference: paymentId
      });
    }

    await connection.commit();
    connection.release();

    return res.status(201).json({
      success: true,
      message: 'Payment captured into escrow & order placed successfully!',
      order: {
        id: newOrderId,
        order_code: orderCode,
        tracking_number: trackingNumber,
        payment_id: paymentId,
        payment_method: paymentMethod,
        subtotal,
        discount_amount: discountAmount,
        gift_card_used: giftCardUsed,
        delivery_fee: deliveryFee,
        total_amount: finalTotal,
        order_status: 'Ordered',
        escrow_status: escrowStatus,
        aml_flagged: isAmlFlagged
      }
    });
  } catch (error) {
    await connection.rollback();
    connection.release();
    console.error('Place Order Error:', error);
    return res.status(400).json({ success: false, message: error.message || 'Failed to place order.' });
  }
}

/**
 * GET /api/orders/my-orders
 */
async function getMyOrders(req, res) {
  try {
    const [orders] = await pool.query(
      'SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC',
      [req.user.id]
    );
    if (orders.length === 0) {
      return res.status(200).json({ success: true, orders: [] });
    }

    const orderIds = orders.map((o) => o.id);
    const [items] = await pool.query(
      `SELECT oi.*, p.image AS product_image, p.state AS product_state, p.gi_certificate_code
       FROM order_items oi
       LEFT JOIN products p ON oi.product_id = p.id
       WHERE oi.order_id IN (?)`,
      [orderIds]
    );

    const [returns] = await pool.query(
      'SELECT * FROM return_requests WHERE buyer_id = ? ORDER BY created_at DESC',
      [req.user.id]
    );

    const enriched = orders.map((order) => ({
      ...order,
      items: items.filter((i) => i.order_id === order.id),
      returns: returns.filter((r) => r.order_id === order.id)
    }));

    return res.status(200).json({ success: true, orders: enriched });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to load orders.' });
  }
}

/**
 * GET /api/orders/:id/invoice
 * Unlocks Retail Tax Invoice & Authenticity Certificate ONLY after order reaches Delivered.
 */
async function getOrderInvoice(req, res) {
  try {
    const orderId = Number(req.params.id);
    const [orders] = await pool.query('SELECT * FROM orders WHERE id = ? AND user_id = ?', [
      orderId,
      req.user.id
    ]);

    if (orders.length === 0) {
      return res.status(404).json({ success: false, message: 'Order not found.' });
    }

    const order = orders[0];
    if (order.order_status !== 'Delivered') {
      return res.status(403).json({
        success: false,
        message: 'Tax Invoice and Authenticity Certificate unlock only after order delivery.'
      });
    }

    const [items] = await pool.query(
      `SELECT oi.*, p.state, p.artisan_name, p.gi_certificate_code, s.store_name, s.gstin, s.license_number
       FROM order_items oi
       LEFT JOIN products p ON oi.product_id = p.id
       LEFT JOIN sellers s ON oi.seller_id = s.id
       WHERE oi.order_id = ?`,
      [orderId]
    );

    return res.status(200).json({
      success: true,
      invoice: {
        invoiceNumber: `INV-${order.order_code}`,
        order,
        buyer: { name: req.user.name, email: req.user.email, phone: req.user.phone },
        items
      }
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to generate invoice.' });
  }
}

/**
 * POST /api/orders/:id/return
 * Buyer initiates a reverse-logistics return request linked to an order.
 */
async function submitReturnRequest(req, res) {
  try {
    const orderId = Number(req.params.id);
    const { productId, reason } = req.body;

    if (!reason || reason.trim().length < 5) {
      return res.status(400).json({ success: false, message: 'Please describe the reason for return.' });
    }

    const [orders] = await pool.query('SELECT * FROM orders WHERE id = ? AND user_id = ?', [
      orderId,
      req.user.id
    ]);
    if (orders.length === 0) {
      return res.status(404).json({ success: false, message: 'Order not found.' });
    }
    if (orders[0].order_status === 'Cancelled') {
      return res.status(400).json({ success: false, message: 'Cancelled orders cannot be returned.' });
    }

    const [items] = await pool.query(
      'SELECT * FROM order_items WHERE order_id = ? AND (? IS NULL OR product_id = ?) LIMIT 1',
      [orderId, productId || null, productId || null]
    );
    if (items.length === 0) {
      return res.status(400).json({ success: false, message: 'Order item not found.' });
    }

    const item = items[0];
    const refundTarget = Number(item.price) * Number(item.quantity);

    const [retRes] = await pool.query(
      `INSERT INTO return_requests (order_id, product_id, buyer_id, seller_id, reason, refund_amount, status)
       VALUES (?, ?, ?, ?, ?, ?, 'pending')`,
      [orderId, item.product_id, req.user.id, item.seller_id, reason.trim(), refundTarget]
    );

    await pushNotification(pool, {
      targetRole: 'seller',
      type: 'return',
      title: `Return Request on ${orders[0].order_code}`,
      message: `Buyer requested return for ${item.product_name}: "${reason.trim()}"`
    });

    await logAudit(pool, {
      actorId: req.user.id,
      actorRole: 'buyer',
      action: 'RETURN_REQUESTED',
      entityType: 'return_requests',
      entityId: retRes.insertId,
      details: `Buyer requested return on order ${orders[0].order_code}`
    });

    return res.status(201).json({
      success: true,
      message: 'Return request submitted to the Artisan Seller & Reverse Logistics team.'
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to submit return request.' });
  }
}

/**
 * POST /api/orders/:id/cancel
 * Buyer can cancel an order ONLY before the seller processes it.
 */
async function cancelBuyerOrder(req, res) {
  try {
    const orderId = Number(req.params.id);
    const reason = (req.body.reason || 'Cancelled by buyer before seller processing').trim();

    const [orders] = await pool.query('SELECT * FROM orders WHERE id = ? AND user_id = ?', [
      orderId,
      req.user.id
    ]);
    if (orders.length === 0) {
      return res.status(404).json({ success: false, message: 'Order not found.' });
    }

    const order = orders[0];
    if (order.order_status !== 'Ordered' || order.seller_fulfillment_status !== 'new') {
      return res.status(400).json({
        success: false,
        message: 'Cannot cancel: Seller has already processed or dispatched this order.'
      });
    }

    const [cancelled] = await pool.query(
      "UPDATE orders SET order_status = 'Cancelled', seller_fulfillment_status = 'cancelled', cancellation_reason = ?, escrow_status = 'refunded' WHERE id = ? AND order_status = 'Ordered'",
      [reason, orderId]
    );
    if (cancelled.affectedRows) await require('../utils/ledger').reverseSellerEarnings(pool, orderId);

    await logAudit(pool, {
      actorId: req.user.id,
      actorRole: 'buyer',
      action: 'BUYER_ORDER_CANCELLED',
      entityType: 'orders',
      entityId: orderId,
      details: `Buyer cancelled ${order.order_code} before seller processing`
    });

    return res.status(200).json({
      success: true,
      message: `Order ${order.order_code} cancelled and payment refunded.`
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to cancel order.' });
  }
}

/**
 * GET /api/orders/ledger
 * Buyer personal transaction ledger.
 */
async function getBuyerLedger(req, res) {
  try {
    const [rows] = await pool.query(
      `SELECT id, order_code, payment_id, payment_method, subtotal, discount_amount,
              gift_card_used, delivery_fee, total_amount, escrow_status, order_status, created_at
       FROM orders WHERE user_id = ? ORDER BY created_at DESC`,
      [req.user.id]
    );
    return res.status(200).json({ success: true, ledger: rows });
  } catch {
    return res.status(500).json({ success: false, message: 'Failed to load transaction ledger.' });
  }
}

/**
 * GET /api/orders/wishlist & POST /api/orders/wishlist/:productId
 */
async function getBuyerWishlist(req, res) {
  try {
    const [items] = await pool.query(
      `SELECT p.id, p.name, p.mrp, ${salePrice()} AS price, p.stock, p.image, p.state, p.category,
              p.artisan_name, p.is_new_for_seller, s.kyc_status AS seller_kyc_status
       FROM wishlists w
       INNER JOIN products p ON w.product_id = p.id
       INNER JOIN sellers s ON p.seller_id = s.id
       WHERE w.user_id = ?
       ORDER BY w.created_at DESC`,
      [req.user.id]
    );
    return res.status(200).json({ success: true, products: items });
  } catch {
    return res.status(500).json({ success: false, message: 'Failed to load wishlist.' });
  }
}

async function toggleBuyerWishlist(req, res) {
  try {
    const productId = Number(req.params.productId);
    const [existing] = await pool.query(
      'SELECT id FROM wishlists WHERE user_id = ? AND product_id = ?',
      [req.user.id, productId]
    );
    if (existing.length > 0) {
      await pool.query('DELETE FROM wishlists WHERE id = ?', [existing[0].id]);
      return res.status(200).json({ success: true, saved: false, message: 'Removed from wishlist.' });
    }
    await pool.query('INSERT INTO wishlists (user_id, product_id) VALUES (?, ?)', [req.user.id, productId]);
    return res.status(200).json({ success: true, saved: true, message: 'Saved to your wishlist!' });
  } catch {
    return res.status(500).json({ success: false, message: 'Failed to update wishlist.' });
  }
}

/**
 * GET /api/orders/giftcards/my
 */
async function getMyGiftCards(req, res) {
  try {
    const [cards] = await pool.query(
      'SELECT id, code, balance, initial_amount, message, expiry_date, is_active FROM gift_cards WHERE owner_user_id = ? OR owner_user_id IS NULL ORDER BY id DESC',
      [req.user.id]
    );
    return res.status(200).json({ success: true, giftCards: cards });
  } catch {
    return res.status(500).json({ success: false, giftCards: [] });
  }
}

module.exports = {
  placeOrder,
  getMyOrders,
  getOrderInvoice,
  submitReturnRequest,
  cancelBuyerOrder,
  getBuyerLedger,
  getBuyerWishlist,
  toggleBuyerWishlist,
  getMyGiftCards
};
