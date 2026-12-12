// ============================================================================
// Cart, Coupons & Gift Card Routes (backend/routes/cartRoutes.js)
// Strictly Buyer Only (Guests, Sellers, Admin, etc. blocked)
// ============================================================================

const express = require('express');
const router = express.Router();
const {
  getCart,
  addToCart,
  updateCartItem,
  removeCartItem,
  validateCoupon,
  validateGiftCard,
  getActiveCoupons
} = require('../controllers/cartController');
const { verifyToken, requireRoles } = require('../middleware/authMiddleware');

// Public promo offers endpoint so storefront can show active coupon codes
router.get('/offers', getActiveCoupons);

// All Cart & Coupon actions strictly require Buyer role
router.use(verifyToken, requireRoles('buyer'));

router.get('/', getCart);
router.post('/', addToCart);
router.post('/validate-coupon', validateCoupon);
router.post('/validate-giftcard', validateGiftCard);
router.put('/:id', updateCartItem);
router.delete('/:id', removeCartItem);

module.exports = router;
