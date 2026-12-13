const { salePrice } = require('../utils/sale');
// ============================================================================
// Enterprise Cart, Coupons & Gift Cards Controller (cartController.js)
// Strictly accessible to authenticated Buyers (Guests & non-buyers blocked).
// Enforces ₹1,999 Free Shipping threshold (₹150 below ₹1,999) and coupon rules.
// ============================================================================

const { pool } = require('../config/db');

/**
 * Computes cart items, subtotal, delivery fee (₹150 below ₹1,999), and totals.
 */
async function fetchBuyerCartData(userId) {
  const [items] = await pool.query(
    `
    SELECT 
      c.id AS cart_id,
      c.quantity,
      p.id AS product_id,
      p.seller_id,
      p.name,
      p.mrp,
      ${salePrice()} AS price,
      p.stock,
      p.image,
      p.state,
      p.category,
      p.dispatch_hours,
      p.dispatch_minutes,
      (${salePrice()} * c.quantity) AS item_subtotal
    FROM cart c
    INNER JOIN products p ON c.product_id = p.id
    INNER JOIN sellers s ON p.seller_id = s.id
    WHERE c.user_id = ? AND p.is_locked = 0 AND s.kyc_status = 'verified'
    ORDER BY c.id DESC
    `,
    [userId]
  );

  let subtotal = 0;
  let totalItems = 0;
  for (const item of items) {
    subtotal += Number(item.item_subtotal);
    totalItems += Number(item.quantity);
  }

  subtotal = Number(subtotal.toFixed(2));
  // Enterprise Shipping Rule: Free insured shipping >= ₹1,999; ₹150 below ₹1,999
  const deliveryFee = subtotal === 0 ? 0 : subtotal >= 1999 ? 0 : 150;

  return {
    items,
    subtotal,
    deliveryFee,
    totalItems
  };
}

async function getCart(req, res) {
  try {
    const cartData = await fetchBuyerCartData(req.user.id);
    return res.status(200).json({ success: true, ...cartData });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to load cart.' });
  }
}

async function addToCart(req, res) {
  try {
    const productId = Number(req.body.productId);
    const quantity = Number(req.body.quantity) || 1;

    if (!Number.isInteger(productId) || productId <= 0 || quantity <= 0) {
      return res.status(400).json({ success: false, message: 'Valid product and positive quantity required.' });
    }

    const [products] = await pool.query(
      `SELECT p.id, p.name, p.stock
       FROM products p
       INNER JOIN sellers s ON p.seller_id = s.id
       WHERE p.id = ? AND p.is_locked = 0 AND s.kyc_status = 'verified'`,
      [productId]
    );

    if (products.length === 0) {
      return res.status(404).json({ success: false, message: 'Product unavailable or seller unverified.' });
    }

    const product = products[0];
    if (product.stock <= 0) {
      return res.status(400).json({ success: false, message: 'This handicraft is currently out of stock.' });
    }

    const [existing] = await pool.query(
      'SELECT id, quantity FROM cart WHERE user_id = ? AND product_id = ?',
      [req.user.id, productId]
    );

    if (existing.length > 0) {
      const nextQty = Math.min(existing[0].quantity + quantity, product.stock);
      await pool.query('UPDATE cart SET quantity = ? WHERE id = ?', [nextQty, existing[0].id]);
    } else {
      await pool.query(
        'INSERT INTO cart (user_id, product_id, quantity) VALUES (?, ?, ?)',
        [req.user.id, productId, Math.min(quantity, product.stock)]
      );
    }

    const cartData = await fetchBuyerCartData(req.user.id);
    return res.status(200).json({
      success: true,
      message: `${product.name} added to cart.`,
      ...cartData
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to add item to cart.' });
  }
}

async function updateCartItem(req, res) {
  try {
    const cartId = Number(req.params.id);
    const quantity = Number(req.body.quantity);

    if (!Number.isInteger(cartId) || !Number.isInteger(quantity)) {
      return res.status(400).json({ success: false, message: 'Valid cart ID and integer quantity required.' });
    }

    if (quantity <= 0) {
      await pool.query('DELETE FROM cart WHERE id = ? AND user_id = ?', [cartId, req.user.id]);
      const cartData = await fetchBuyerCartData(req.user.id);
      return res.status(200).json({ success: true, message: 'Item removed from cart.', ...cartData });
    }

    const [rows] = await pool.query(
      'SELECT c.id, p.stock FROM cart c INNER JOIN products p ON c.product_id = p.id WHERE c.id = ? AND c.user_id = ?',
      [cartId, req.user.id]
    );
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Cart item not found.' });
    }
    if (quantity > rows[0].stock) {
      return res.status(400).json({ success: false, message: `Only ${rows[0].stock} units in stock.` });
    }

    await pool.query('UPDATE cart SET quantity = ? WHERE id = ? AND user_id = ?', [quantity, cartId, req.user.id]);
    const cartData = await fetchBuyerCartData(req.user.id);
    return res.status(200).json({ success: true, message: 'Quantity updated.', ...cartData });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to update cart.' });
  }
}

async function removeCartItem(req, res) {
  try {
    const cartId = Number(req.params.id);
    await pool.query('DELETE FROM cart WHERE id = ? AND user_id = ?', [cartId, req.user.id]);
    const cartData = await fetchBuyerCartData(req.user.id);
    return res.status(200).json({ success: true, message: 'Item removed from cart.', ...cartData });
  } catch {
    return res.status(500).json({ success: false, message: 'Failed to remove item.' });
  }
}

/**
 * Helper to validate a coupon against subtotal and active date window.
 */
async function evaluateCoupon(code, subtotal) {
  const [rows] = await pool.query('SELECT * FROM coupons WHERE code = ? AND is_active = 1', [
    String(code || '').trim().toUpperCase()
  ]);

  if (rows.length === 0) {
    throw new Error('Invalid or inactive promotional coupon code.');
  }

  const coupon = rows[0];
  const today = new Date().toISOString().slice(0, 10);
  const start = new Date(coupon.start_date).toISOString().slice(0, 10);
  const expiry = new Date(coupon.expiry_date).toISOString().slice(0, 10);

  if (today < start || today > expiry) {
    throw new Error(`Coupon ${coupon.code} is outside its active validity window.`);
  }

  if (Number(subtotal) < Number(coupon.min_order_value)) {
    throw new Error(
      `Coupon ${coupon.code} requires a minimum order of ₹${Number(coupon.min_order_value).toLocaleString('en-IN')}.`
    );
  }

  const rawDiscount = (Number(subtotal) * Number(coupon.discount_percent)) / 100;
  const discountAmount = Number(Math.min(rawDiscount, Number(coupon.max_discount)).toFixed(2));

  return { coupon, discountAmount };
}

/**
 * POST /api/cart/validate-coupon
 */
async function validateCoupon(req, res) {
  try {
    const { code, subtotal } = req.body;
    const { coupon, discountAmount } = await evaluateCoupon(code, subtotal);
    return res.status(200).json({
      success: true,
      message: `Coupon ${coupon.code} applied! Saved ₹${discountAmount}.`,
      coupon: {
        code: coupon.code,
        description: coupon.description,
        discount_percent: coupon.discount_percent,
        max_discount: Number(coupon.max_discount),
        min_order_value: Number(coupon.min_order_value),
        discountAmount
      }
    });
  } catch (error) {
    return res.status(400).json({ success: false, message: error.message });
  }
}

/**
 * POST /api/cart/validate-giftcard
 */
async function validateGiftCard(req, res) {
  try {
    const code = String(req.body.code || '').trim().toUpperCase();
    const [rows] = await pool.query('SELECT * FROM gift_cards WHERE code = ? AND is_active = 1', [code]);
    if (rows.length === 0) {
      return res.status(400).json({ success: false, message: 'Gift card code not found or inactive.' });
    }
    const card = rows[0];
    const today = new Date().toISOString().slice(0, 10);
    const expiry = new Date(card.expiry_date).toISOString().slice(0, 10);
    if (today > expiry || Number(card.balance) <= 0) {
      return res.status(400).json({ success: false, message: 'This gift card has expired or has ₹0 balance.' });
    }
    return res.status(200).json({
      success: true,
      message: `Gift Card ${card.code} valid! Available balance: ₹${Number(card.balance).toLocaleString('en-IN')}.`,
      giftCard: {
        code: card.code,
        balance: Number(card.balance),
        message: card.message
      }
    });
  } catch {
    return res.status(500).json({ success: false, message: 'Failed to validate gift card.' });
  }
}

/**
 * GET /api/cart/offers
 * Public/Buyer: lists active coupons for promo visibility.
 */
async function getActiveCoupons(req, res) {
  try {
    const [coupons] = await pool.query(
      'SELECT code, description, discount_percent, max_discount, min_order_value, expiry_date FROM coupons WHERE is_active = 1 ORDER BY discount_percent DESC'
    );
    return res.status(200).json({ success: true, coupons });
  } catch {
    return res.status(500).json({ success: false, coupons: [] });
  }
}

module.exports = {
  fetchBuyerCartData,
  evaluateCoupon,
  getCart,
  addToCart,
  updateCartItem,
  removeCartItem,
  validateCoupon,
  validateGiftCard,
  getActiveCoupons
};
