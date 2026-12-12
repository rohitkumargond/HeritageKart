// ============================================================================
// Public Product & Storefront Routes (backend/routes/productRoutes.js)
// ============================================================================

const express = require('express');
const router = express.Router();
const {
  getAllProducts,
  getStateSummary,
  getPublicAnnouncements,
  getPublicBanners,
  getStatesList,
  getProductsByIds,
  getProductById,
  checkPincodeDelivery,
  addProductReview
} = require('../controllers/productController');
const { verifyToken, requireRoles } = require('../middleware/authMiddleware');

router.get('/', getAllProducts);
router.get('/states', getStateSummary);
router.get('/states-list', getStatesList);
router.get('/announcements', getPublicAnnouncements);
router.get('/banners', getPublicBanners);
router.post('/by-ids', getProductsByIds);
router.get('/:id/pincode/:pin', checkPincodeDelivery);
router.get('/:id', getProductById);

// Only authenticated Buyers may post product reviews
router.post('/:id/reviews', verifyToken, requireRoles('buyer'), addProductReview);

module.exports = router;
