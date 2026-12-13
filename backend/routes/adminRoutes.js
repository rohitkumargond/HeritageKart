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
// Banner image upload – memory + base64 so it survives Render ephemeral disk
const bannerUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ok = /jpeg|jpg|png|webp|svg/.test(path.extname(file.originalname).toLowerCase());
    return ok ? cb(null, true) : cb(new Error('Only image files are allowed.'));
  }
});
router.post('/upload-banner-image', bannerUpload.single('image'), async (req, res) => {
  if (!req.file || !req.file.buffer) {
    return res.status(400).json({ success: false, message: 'No image file provided.' });
  }
  try {
    const imageUrl = await require('../utils/mediaStore').saveFile(req.file);
    return res.status(200).json({ success: true, imageUrl });
  } catch (error) {
    console.error('Banner Upload Error:', error);
    return res.status(500).json({ success: false, message: 'Failed to upload image.' });
  }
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
// Project reset is switched off while the site is in use

router.post('/users/password', require('../controllers/adminController').setUserPassword);

router.post('/sale', async (req, res) => {
  const percent = Number(req.body.percent);
  if (!Number.isInteger(percent) || percent < 0 || percent > 90) {
    return res.status(400).json({ success: false, message: 'Enter a whole number from 0 to 90.' });
  }
  try {
    await require('../config/db').pool.query(
      'INSERT INTO site_sale (id, percent) VALUES (1, ?) ON DUPLICATE KEY UPDATE percent = ?', [percent, percent]);
    await require('../utils/sale').loadSale();
    return res.json({ success: true, message: percent ? `${percent}% off is now live on all products.` : 'Sale ended.' });
  } catch (error) {
    console.error('Sale Error:', error);
    return res.status(500).json({ success: false, message: 'Failed to save the sale.' });
  }
});

router.get('/deliveries', async (req, res) => {
  try {
    const [orders] = await require('../config/db').pool.query(
      "SELECT id, order_code, total_amount FROM orders WHERE order_status = 'Out for Delivery' ORDER BY id");
    return res.json({ success: true, orders });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to load deliveries.' });
  }
});

router.post('/banner-auto', async (req, res) => {
  const on = req.body.on ? 1 : 0;
  try {
    await require('../config/db').pool.query(
      'INSERT INTO site_sale (id, percent) VALUES (2, ?) ON DUPLICATE KEY UPDATE percent = ?', [on, on]);
    return res.json({ success: true, message: on ? 'New products will now show in the banner.' : 'Only your chosen banners will show.' });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to save the setting.' });
  }
});

module.exports = router;
