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

router.post('/payment-failed', async (req, res) => {
  try {
    const amount = Number(req.body.amount);
    const { method } = req.body;
    if (!['UPI', 'Card'].includes(method) || !Number.isFinite(amount) || amount < 0) {
      return res.status(400).json({ success: false, message: 'Invalid payment details.' });
    }
    await require('../utils/auditHelper').recordPayment(require('../config/db').pool, {
      user: req.user, amount, method, status: 'FAILED', reason: String(req.body.reason || 'Payment failed').slice(0, 255)
    });
    return res.json({ success: true });
  } catch (error) {
    console.error('Payment Failed Log Error:', error);
    return res.status(500).json({ success: false, message: 'Could not save the transaction.' });
  }
});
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
