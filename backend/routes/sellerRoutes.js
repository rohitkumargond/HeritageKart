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
// The files are then saved in the database (see utils/mediaStore.js).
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

router.post('/upload-kyc-proofs', upload.array('proofs', 5), async (req, res) => {
  if (!req.files || req.files.length === 0) {
    return res.status(400).json({ success: false, message: 'Please upload at least one proof image.' });
  }
  try {
    const urls = await Promise.all(req.files.map(require('../utils/mediaStore').saveFile));
    return res.status(200).json({ success: true, proofUrls: urls });
  } catch (error) {
    console.error('KYC Upload Error:', error);
    return res.status(500).json({ success: false, message: 'Failed to upload proofs.' });
  }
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

// Seller moves a packed order along; only the Admin can mark it Delivered
router.post('/orders/:orderId/advance', async (req, res) => {
  const steps = { Dispatched: 'Processed', 'Out for Delivery': 'Dispatched' };
  const next = req.body.status;
  if (!Object.hasOwn(steps, next)) return res.status(400).json({ success: false, message: 'Invalid status.' });
  try {
    const { pool } = require('../config/db');
    const [result] = await pool.query(
      `UPDATE orders SET order_status = ? WHERE id = ? AND order_status = ? AND id IN
       (SELECT oi.order_id FROM order_items oi INNER JOIN sellers s ON s.id = oi.seller_id WHERE s.user_id = ?)`,
      [next, Number(req.params.orderId), steps[next], req.user.id]
    );
    if (!result.affectedRows) return res.status(400).json({ success: false, message: 'Order cannot move to that step.' });
    return res.json({ success: true, message: `Order marked ${next}.` });
  } catch (error) {
    console.error('Advance Order Error:', error);
    return res.status(500).json({ success: false, message: 'Failed to update the order.' });
  }
});

module.exports = router;
