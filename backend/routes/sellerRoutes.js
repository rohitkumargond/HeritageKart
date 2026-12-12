// ============================================================================
// Seller / Artisan Portal Routes (backend/routes/sellerRoutes.js)
// Strictly Seller Only
// ============================================================================

const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const router = express.Router();
const {
  getSellerDashboard,
  submitKyc,
  createSellerProduct,
  updateSellerProduct,
  deleteSellerProduct,
  processSellerOrder,
  cancelSellerOrder,
  handleReturnRequest,
  requestWithdrawal,
  uploadSellerImage
} = require('../controllers/sellerController');
const { verifyToken, requireRoles } = require('../middleware/authMiddleware');

router.use(verifyToken, requireRoles('seller'));

// Ensure uploads directory exists under public/images (served statically)
const UPLOAD_DIR = path.join(__dirname, '..', '..', 'public', 'images', 'uploads');
if (!fs.existsSync(UPLOAD_DIR)) {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOAD_DIR),
  filename: (req, file, cb) => {
    const safeName = file.originalname.replace(/\s+/g, '-').toLowerCase();
    const unique = `${Date.now()}-${safeName}`;
    cb(null, unique);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowed = /jpeg|jpg|png|webp|svg/;
    const extOk = allowed.test(path.extname(file.originalname).toLowerCase());
    const mimeOk = allowed.test(file.mimetype);
    if (extOk && mimeOk) {
      return cb(null, true);
    }
    return cb(new Error('Only image files (jpg, jpeg, png, webp, svg) are allowed.'));
  }
});

router.post('/upload-image', upload.single('image'), uploadSellerImage);
// Add inside backend/routes/sellerRoutes.js after router.post('/upload-image', ...)
router.post('/upload-kyc-proofs', upload.array('proofs', 5), (req, res) => {
  if (!req.files || req.files.length === 0) {
    return res.status(400).json({ success: false, message: 'Please upload at least one proof image.' });
  }
  const urls = req.files.map((f) => `/images/uploads/${f.filename}`);
  return res.status(200).json({ success: true, proofUrls: urls });
});

router.get('/dashboard', getSellerDashboard);
router.post('/kyc', submitKyc);
router.post('/products', createSellerProduct);
router.put('/products/:id', updateSellerProduct);
router.delete('/products/:id', deleteSellerProduct);
router.post('/orders/:orderId/process', processSellerOrder);
router.post('/orders/:orderId/cancel', cancelSellerOrder);
router.post('/returns/:returnId/decision', handleReturnRequest);
router.post('/withdrawals', requestWithdrawal);

module.exports = router;
