// ============================================================================
// Seller / Artisan Portal Routes (backend/routes/sellerRoutes.js)
// Strictly Seller Only
// ============================================================================

const express = require('express');
const multer = require('multer');
const path = require('path');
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

// Use memory storage so images survive Render ephemeral filesystem.
// Images are converted to base64 data URLs and stored in the database.
const storage = multer.memoryStorage();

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

router.post('/upload-kyc-proofs', upload.array('proofs', 5), (req, res) => {
  if (!req.files || req.files.length === 0) {
    return res.status(400).json({ success: false, message: 'Please upload at least one proof image.' });
  }
  // Convert each file buffer to a persistent base64 data URL
  const urls = req.files.map((f) => {
    const mime = f.mimetype || 'image/jpeg';
    const b64 = f.buffer.toString('base64');
    return `data:${mime};base64,${b64}`;
  });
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
