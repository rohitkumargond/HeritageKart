// ============================================================================
// FinOps & Security Officer Routes (backend/routes/finopsRoutes.js)
// Strictly FinOps Role Only
// ============================================================================

const express = require('express');
const router = express.Router();
const {
  getFinopsDashboard,
  enforceFraudAlert,
  verifyAmlPan,
  advanceWithdrawalPayout,
  processReturnRefund
} = require('../controllers/finopsController');
const { verifyToken, requireRoles } = require('../middleware/authMiddleware');

router.use(verifyToken, requireRoles('finops'));

router.get('/dashboard', getFinopsDashboard);
router.get('/transactions', async (req, res) => {
  try {
    const [rows] = await require('../config/db').pool.query(
      `SELECT t.*, u.name, u.email FROM payment_transactions t
       LEFT JOIN users u ON u.id = t.user_id ORDER BY t.id DESC LIMIT 200`
    );
    return res.json({ success: true, transactions: rows });
  } catch (error) {
    console.error('Transactions Error:', error);
    return res.status(500).json({ success: false, message: 'Failed to load transactions.' });
  }
});
router.post('/fraud/:id/enforce', enforceFraudAlert);
router.post('/aml/:orderId/verify-pan', verifyAmlPan);
router.post('/withdrawals/:id/advance', advanceWithdrawalPayout);
router.post('/returns/:id/refund', processReturnRefund);

module.exports = router;
