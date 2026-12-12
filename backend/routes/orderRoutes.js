// ============================================================================
// Buyer Order, Invoice, Return, Wishlist & Ledger Routes (orderRoutes.js)
// Strictly Buyer Only
// ============================================================================

const express = require('express');
const router = express.Router();
const {
  placeOrder,
  getMyOrders,
  getOrderInvoice,
  submitReturnRequest,
  cancelBuyerOrder,
  getBuyerLedger,
  getBuyerWishlist,
  toggleBuyerWishlist,
  getMyGiftCards
} = require('../controllers/orderController');
const { verifyToken, requireRoles } = require('../middleware/authMiddleware');

router.use(verifyToken, requireRoles('buyer'));

router.post('/', placeOrder);
router.get('/my-orders', getMyOrders);
router.get('/ledger', getBuyerLedger);
router.get('/wishlist', getBuyerWishlist);
router.post('/wishlist/:productId', toggleBuyerWishlist);
router.get('/giftcards/my', getMyGiftCards);
router.get('/:id/invoice', getOrderInvoice);
router.post('/:id/return', submitReturnRequest);
router.post('/:id/cancel', cancelBuyerOrder);

module.exports = router;
