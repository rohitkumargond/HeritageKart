const { SALE_PRICE } = require('../utils/sale');
// ============================================================================
// Enterprise Product & Storefront Controller (productController.js)
// Serves public catalog (only verified, unlocked products), PIN code delivery
// estimator, authenticity proof records, announcements, and buyer reviews.
// ============================================================================

const { pool } = require('../config/db');

/**
 * GET /api/products
 * Public: returns verified & unlocked products with seller verification flags,
 * MRP/discount calculations, dispatch cutoffs, and exclusive NEW badge flag.
 */
async function getAllProducts(req, res) {
  try {
    const { search, state, category, minPrice, maxPrice, sort, featured } = req.query;

    let sql = `
      SELECT 
        p.id, p.seller_id, p.name, p.description, p.mrp, ${SALE_PRICE} AS price, p.stock, p.image,
        p.state, p.category, p.artisan_name, p.heritage_story,
        p.dispatch_hours, p.dispatch_minutes, p.gi_certificate_code, p.is_new_for_seller,
        s.store_name, s.kyc_status AS seller_kyc_status, s.license_number AS seller_license_number,
        ROUND(COALESCE(AVG(r.rating), 4.7), 1) AS avg_rating,
        COUNT(r.id) AS review_count
      FROM products p
      INNER JOIN sellers s ON p.seller_id = s.id
      LEFT JOIN reviews r ON p.id = r.product_id
      WHERE p.is_locked = 0 AND s.kyc_status = 'verified'
    `;

    const params = [];

    if (search && search.trim() !== '') {
      sql += ` AND (
        p.name LIKE ? OR p.description LIKE ? OR p.state LIKE ?
        OR p.category LIKE ? OR p.artisan_name LIKE ? OR s.store_name LIKE ?
      )`;
      const kw = `%${search.trim()}%`;
      params.push(kw, kw, kw, kw, kw, kw);
    }

    if (state && state.trim() !== '' && state !== 'All') {
      sql += ' AND p.state = ?';
      params.push(state.trim());
    }

    if (category && category.trim() !== '' && category !== 'All') {
      sql += ' AND p.category = ?';
      params.push(category.trim());
    }

    if (minPrice !== undefined && minPrice !== '' && !Number.isNaN(Number(minPrice))) {
      sql += ` AND ${SALE_PRICE} >= ?`;
      params.push(Number(minPrice));
    }

    if (maxPrice !== undefined && maxPrice !== '' && !Number.isNaN(Number(maxPrice))) {
      sql += ` AND ${SALE_PRICE} <= ?`;
      params.push(Number(maxPrice));
    }

    sql += ` GROUP BY
      p.id, p.seller_id, p.name, p.description, p.mrp, ${SALE_PRICE} AS price, p.stock, p.image,
      p.state, p.category, p.artisan_name, p.heritage_story,
      p.dispatch_hours, p.dispatch_minutes, p.gi_certificate_code, p.is_new_for_seller,
      s.store_name, s.kyc_status, s.license_number`;

    if (sort === 'price_asc') {
      sql += ` ORDER BY ${SALE_PRICE} ASC`;
    } else if (sort === 'price_desc') {
      sql += ` ORDER BY ${SALE_PRICE} DESC`;
    } else {
      sql += ' ORDER BY p.is_new_for_seller DESC, p.id ASC';
    }

    if (featured === 'true') {
      sql += ' LIMIT 8';
    }

    const [products] = await pool.query(sql, params);
    return res.status(200).json({ success: true, count: products.length, products });
  } catch (error) {
    console.error('Get Products Error:', error);
    return res.status(500).json({ success: false, message: 'Failed to load products.' });
  }
}

/**
 * GET /api/products/states
 */
async function getStateSummary(req, res) {
  try {
    const [states] = await pool.query(`
      SELECT p.state, COUNT(*) AS product_count, MIN(p.image) AS sample_image
      FROM products p
      INNER JOIN sellers s ON p.seller_id = s.id
      WHERE p.is_locked = 0 AND s.kyc_status = 'verified'
      GROUP BY p.state
      ORDER BY p.state ASC
    `);
    return res.status(200).json({ success: true, states });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to load state directory.' });
  }
}

/**
 * GET /api/products/announcements
 * Public: returns active global admin announcements for storefront banners.
 */
async function getPublicAnnouncements(req, res) {
  try {
    const [rows] = await pool.query(
      'SELECT id, title, message, severity, created_at FROM announcements WHERE is_active = 1 ORDER BY created_at DESC LIMIT 3'
    );
    return res.status(200).json({ success: true, announcements: rows });
  } catch (error) {
    return res.status(500).json({ success: false, announcements: [] });
  }
}

/**
 * POST /api/products/by-ids
 * Public: resolves guest wishlist IDs into full product objects.
 */
async function getProductsByIds(req, res) {
  try {
    const { ids } = req.body;
    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(200).json({ success: true, products: [] });
    }
    const cleanIds = ids.map(Number).filter((n) => Number.isInteger(n) && n > 0);
    if (cleanIds.length === 0) {
      return res.status(200).json({ success: true, products: [] });
    }

    const [products] = await pool.query(
      `SELECT p.id, p.name, p.mrp, ${SALE_PRICE} AS price, p.stock, p.image, p.state, p.category, p.artisan_name,
              p.is_new_for_seller, s.kyc_status AS seller_kyc_status, s.license_number AS seller_license_number
       FROM products p
       INNER JOIN sellers s ON p.seller_id = s.id
       WHERE p.id IN (?) AND p.is_locked = 0 AND s.kyc_status = 'verified'`,
      [cleanIds]
    );
    return res.status(200).json({ success: true, products });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to load saved items.' });
  }
}

/**
 * GET /api/products/:id
 * Public: returns product details, seller verification & authenticity proof, and reviews.
 */
async function getProductById(req, res) {
  try {
    const productId = Number(req.params.id);
    if (!Number.isInteger(productId) || productId <= 0) {
      return res.status(400).json({ success: false, message: 'Invalid product ID.' });
    }

    const [productRows] = await pool.query(
      `
      SELECT 
        p.*, ${SALE_PRICE} AS price, s.store_name, s.kyc_status AS seller_kyc_status, s.license_number AS seller_license_number,
        s.registered_state AS seller_state,
        ROUND(COALESCE(AVG(r.rating), 4.7), 1) AS avg_rating,
        COUNT(r.id) AS review_count
      FROM products p
      INNER JOIN sellers s ON p.seller_id = s.id
      LEFT JOIN reviews r ON p.id = r.product_id
      WHERE p.id = ? AND p.is_locked = 0 AND s.kyc_status = 'verified'
      GROUP BY
        p.id, p.seller_id, p.name, p.description, p.mrp, ${SALE_PRICE} AS price, p.stock, p.image,
        p.state, p.category, p.artisan_name, p.heritage_story, p.dispatch_hours,
        p.dispatch_minutes, p.gi_certificate_code, p.is_new_for_seller, p.is_locked, p.created_at,
        s.store_name, s.kyc_status, s.license_number, s.registered_state
      `,
      [productId]
    );

    if (productRows.length === 0) {
      return res.status(404).json({ success: false, message: 'Product not found or currently unavailable.' });
    }

    const [reviews] = await pool.query(
      `SELECT r.id, r.rating, r.comment, r.created_at, u.name AS reviewer_name
       FROM reviews r
       INNER JOIN users u ON r.user_id = u.id
       WHERE r.product_id = ?
       ORDER BY r.created_at DESC`,
      [productId]
    );

    return res.status(200).json({
      success: true,
      product: productRows[0],
      reviews
    });
  } catch (error) {
    console.error('Get Product Detail Error:', error);
    return res.status(500).json({ success: false, message: 'Failed to load product details.' });
  }
}

/**
 * GET /api/products/:id/pincode/:pin
 * Public (Guests & Buyers): estimates dispatch cutoff & delivery ETA by PIN code.
 */
async function checkPincodeDelivery(req, res) {
  try {
    const productId = Number(req.params.id);
    const pin = String(req.params.pin || '').trim();

    if (!/^[1-9]\d{5}$/.test(pin)) {
      return res.status(400).json({
        success: false,
        message: 'Please enter a valid 6-digit Indian PIN code (e.g., 560038 or 110001).'
      });
    }

    const [rows] = await pool.query(
      'SELECT id, name, state, stock, dispatch_hours, dispatch_minutes FROM products WHERE id = ?',
      [productId]
    );
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Product not found.' });
    }

    const product = rows[0];
    // Map first PIN digit to Indian postal zone & realistic transit days
    const zoneMap = {
      '1': { zone: 'North India (Delhi/NCR, Punjab, JK)', days: 3 },
      '2': { zone: 'North-Central (UP, Uttarakhand)', days: 3 },
      '3': { zone: 'West India (Rajasthan, Gujarat)', days: 3 },
      '4': { zone: 'West-Central (Maharashtra, MP, CG)', days: 4 },
      '5': { zone: 'South-Central (Karnataka, Telangana, AP)', days: 4 },
      '6': { zone: 'South India (Tamil Nadu, Kerala)', days: 4 },
      '7': { zone: 'East & North-East (WB, Odisha, Assam)', days: 5 },
      '8': { zone: 'Eastern Heartland (Bihar, Jharkhand)', days: 3 },
      '9': { zone: 'Army Postal Service / Special Zone', days: 6 }
    };

    const zoneInfo = zoneMap[pin[0]] || { zone: 'Pan-India Express', days: 5 };
    const extraHoursDays = Math.ceil((product.dispatch_hours || 24) / 24);
    const totalDays = zoneInfo.days + extraHoursDays;

    const etaDate = new Date();
    etaDate.setDate(etaDate.getDate() + totalDays);

    return res.status(200).json({
      success: true,
      estimate: {
        pincode: pin,
        zone: zoneInfo.zone,
        dispatchWindow: `${product.dispatch_hours}h ${product.dispatch_minutes}m from artisan hub (${product.state})`,
        estimatedDays: totalDays,
        estimatedDate: etaDate.toLocaleDateString('en-IN', {
          weekday: 'short',
          day: 'numeric',
          month: 'short',
          year: 'numeric'
        }),
        codAvailable: true,
        insuredDelivery: true
      }
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to check PIN code delivery.' });
  }
}

/**
 * POST /api/products/:id/reviews
 * Strictly Buyer Only (Guests, Sellers, Admin blocked per Access Control Matrix).
 */
async function addProductReview(req, res) {
  try {
    const productId = Number(req.params.id);
    const numericRating = Number(req.body.rating);
    const comment = (req.body.comment || '').trim();

    if (!Number.isInteger(productId) || productId <= 0) {
      return res.status(400).json({ success: false, message: 'Invalid product ID.' });
    }
    if (!Number.isInteger(numericRating) || numericRating < 1 || numericRating > 5) {
      return res.status(400).json({ success: false, message: 'Rating must be between 1 and 5.' });
    }
    if (comment.length < 3) {
      return res.status(400).json({ success: false, message: 'Please write a review of at least 3 characters.' });
    }

    const [prod] = await pool.query('SELECT id FROM products WHERE id = ?', [productId]);
    if (prod.length === 0) {
      return res.status(404).json({ success: false, message: 'Product not found.' });
    }

    await pool.query(
      'INSERT INTO reviews (user_id, product_id, rating, comment) VALUES (?, ?, ?, ?)',
      [req.user.id, productId, numericRating, comment]
    );

    return res.status(201).json({ success: true, message: 'Review published successfully!' });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to publish review.' });
  }
}

/**
 * GET /api/products/banners
 * Public: active home-page promo banners (admin-managed).
 */
async function getPublicBanners(req, res) {
  try {
    const [rows] = await pool.query(
      'SELECT id, badge, title, subtitle, price_text, image, link, cta_link, cta_label, theme FROM banners WHERE is_active = 1 ORDER BY sort_order ASC, id ASC LIMIT 8'
    );
    const banners = rows.map((b) => ({
      ...b,
      link: b.link && b.link !== 'products.html' ? b.link : (b.cta_link || 'products.html'),
      badge: b.badge || '✦ FEATURED'
    }));
    return res.status(200).json({ success: true, banners });
  } catch (error) {
    return res.status(200).json({ success: true, banners: [] });
  }
}

/**
 * GET /api/products/states-list
 * Public: admin-managed states used for registration & Browse by State.
 */
async function getStatesList(req, res) {
  try {
    const [rows] = await pool.query('SELECT id, name FROM states WHERE is_active = 1 ORDER BY name ASC');
    return res.status(200).json({ success: true, states: rows.map((r) => r.name) });
  } catch {
    return res.status(200).json({ success: true, states: [] });
  }
}

module.exports = {
  getAllProducts,
  getStateSummary,
  getPublicAnnouncements,
  getPublicBanners,
  getStatesList,
  getProductsByIds,
  getProductById,
  checkPincodeDelivery,
  addProductReview
};
