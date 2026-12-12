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
router.post('/fraud/:id/enforce', enforceFraudAlert);
router.post('/aml/:orderId/verify-pan', verifyAmlPan);
router.post('/withdrawals/:id/advance', advanceWithdrawalPayout);
router.post('/returns/:id/refund', processReturnRefund);

module.exports = router;
