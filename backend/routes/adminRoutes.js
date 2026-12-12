// ============================================================================
// Admin Governance Routes (backend/routes/adminRoutes.js)
// Strictly Admin Only
// ============================================================================

const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const router = express.Router();
const {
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
} = require('../controllers/adminController');
const { verifyToken, requireRoles } = require('../middleware/authMiddleware');

router.use(verifyToken, requireRoles('admin'));

// Banner image upload (reuses the same public uploads folder as sellers)
const UPLOAD_DIR = path.join(__dirname, '..', '..', 'public', 'images', 'uploads');
if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });
const bannerUpload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, UPLOAD_DIR),
    filename: (req, file, cb) => {
      const safe = file.originalname.replace(/\s+/g, '-').toLowerCase();
      cb(null, `banner-${Date.now()}-${safe}`);
    }
  }),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ok = /jpeg|jpg|png|webp|svg/.test(path.extname(file.originalname).toLowerCase());
    return ok ? cb(null, true) : cb(new Error('Only image files are allowed.'));
  }
});
router.post('/upload-banner-image', bannerUpload.single('image'), (req, res) => {
  if (!req.file) return res.status(400).json({ success: false, message: 'No image file provided.' });
  return res.status(200).json({ success: true, imageUrl: `/images/uploads/${req.file.filename}` });
});

router.get('/dashboard', getAdminDashboard);
router.post('/kyc/:sellerId/approve', approveSellerKyc);
router.post('/kyc/:sellerId/reject', rejectSellerKyc);
router.post('/kyc/:sellerId/revoke', revokeSellerLicense);
router.put('/orders/:id/status', updateOrderStatus);
router.post('/coupons', createCoupon);
router.delete('/coupons/:id', deleteCoupon);
router.post('/giftcards', createGiftCard);
router.post('/announcements', createAnnouncement);
router.put('/announcements/:id/toggle', toggleAnnouncement);
router.get('/banners', getAdminBanners);
router.post('/banners', createBanner);
router.put('/banners/:id', updateBanner);
router.delete('/banners/:id', deleteBanner);
router.put('/banners/:id/toggle', toggleBanner);
router.get('/states', getAdminStates);
router.post('/states', addAdminState);
router.delete('/states/:id', deleteAdminState);
router.post('/reset', resetProject);

router.post('/users/password', require('../controllers/adminController').setUserPassword);

module.exports = router;
