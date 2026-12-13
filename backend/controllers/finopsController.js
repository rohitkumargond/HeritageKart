// ============================================================================
// FinOps & Security Officer Controller (finopsController.js)
// Monitors flagged transactions (risk 0-100, BIN, IP, billing vs shipping),
// AML high-value orders (> ₹20,000 PAN/26AS checks), 30-day escrow cooling &
// 1% TDS RTGS/NEFT payout handovers, return refunds, and security telemetry.
// ============================================================================

const { pool } = require('../config/db');
const { logAudit, pushNotification } = require('../utils/auditHelper');

/**
 * GET /api/finops/dashboard
 */
async function getFinopsDashboard(req, res) {
  try {
    const [fraudAlerts] = await pool.query(
      `SELECT fa.*, o.order_code, o.total_amount, o.payment_method, o.payment_id,
              o.escrow_status, u.name AS customer_name, u.email AS customer_email, u.is_blocked
       FROM fraud_alerts fa
       INNER JOIN orders o ON fa.order_id = o.id
       INNER JOIN users u ON fa.user_id = u.id
       ORDER BY fa.risk_score DESC, fa.created_at DESC`
    );

    const [amlOrders] = await pool.query(
      `SELECT o.*, u.name AS customer_name, u.email AS customer_email
       FROM orders o
       INNER JOIN users u ON o.user_id = u.id
       WHERE o.aml_flagged = 1 OR o.total_amount > 20000
       ORDER BY o.created_at DESC`
    );

    const [withdrawals] = await pool.query(
      `SELECT w.*, s.store_name, s.artisan_name, s.registered_state, s.gstin
       FROM withdrawals w
       INNER JOIN sellers s ON w.seller_id = s.id
       ORDER BY w.created_at DESC`
    );

    const [returns] = await pool.query(
      `SELECT rr.*, o.order_code, p.name AS product_name, u.name AS buyer_name, s.store_name
       FROM return_requests rr
       INNER JOIN orders o ON rr.order_id = o.id
       INNER JOIN products p ON rr.product_id = p.id
       INNER JOIN users u ON rr.buyer_id = u.id
       INNER JOIN sellers s ON rr.seller_id = s.id
       ORDER BY rr.created_at DESC`
    );

    const [telemetry] = await pool.query(`SELECT * FROM audit_logs WHERE action NOT LIKE '%LOGIN%' ORDER BY created_at DESC LIMIT 40`);

    return res.status(200).json({
      success: true,
      fraudAlerts,
      amlOrders,
      withdrawals,
      returns,
      telemetry
    });
  } catch (error) {
    console.error('FinOps Dashboard Error:', error);
    return res.status(500).json({ success: false, message: 'Failed to load FinOps Security console.' });
  }
}

/**
 * POST /api/finops/fraud/:id/enforce
 * Action: 'cleared' | 'blocked' | 'refunded'
 */
async function enforceFraudAlert(req, res) {
  const connection = await pool.getConnection();
  try {
    const alertId = Number(req.params.id);
    const { action } = req.body;
    if (!['cleared', 'blocked', 'refunded'].includes(action)) {
      connection.release();
      return res.status(400).json({ success: false, message: 'Invalid enforcement action.' });
    }

    const [rows] = await connection.query('SELECT * FROM fraud_alerts WHERE id = ?', [alertId]);
    if (rows.length === 0) {
      connection.release();
      return res.status(404).json({ success: false, message: 'Fraud alert not found.' });
    }
    const alert = rows[0];

    await connection.beginTransaction();

    await connection.query('UPDATE fraud_alerts SET enforcement_status = ? WHERE id = ?', [action, alertId]);

    if (action === 'cleared') {
      await connection.query("UPDATE orders SET escrow_status = 'held' WHERE id = ?", [alert.order_id]);
    } else if (action === 'blocked') {
      await connection.query("UPDATE orders SET escrow_status = 'blocked', order_status = 'Cancelled' WHERE id = ?", [
        alert.order_id
      ]);
      await connection.query('UPDATE users SET is_blocked = 1 WHERE id = ?', [alert.user_id]);
    } else if (action === 'refunded') {
      await connection.query("UPDATE orders SET escrow_status = 'refunded', order_status = 'Cancelled' WHERE id = ?", [
        alert.order_id
      ]);
    }

    await logAudit(connection, {
      actorId: req.user.id,
      actorRole: 'finops',
      action: `FRAUD_${action.toUpperCase()}`,
      entityType: 'fraud_alerts',
      entityId: alertId,
      details: `FinOps enforced "${action}" on Order #${alert.order_id} (Risk ${alert.risk_score}/100)`
    });

    await connection.commit();
    connection.release();

    return res.status(200).json({ success: true, message: `Transaction enforced as "${action}".` });
  } catch (error) {
    await connection.rollback();
    connection.release();
    return res.status(500).json({ success: false, message: 'Failed to enforce risk action.' });
  }
}

/**
 * POST /api/finops/aml/:orderId/verify-pan
 */
async function verifyAmlPan(req, res) {
  try {
    const orderId = Number(req.params.orderId);
    const { panNumber } = req.body;
    if (!panNumber || !/^[A-Z]{5}[0-9]{4}[A-Z]{1}$/.test(panNumber.trim().toUpperCase())) {
      return res.status(400).json({ success: false, message: 'Enter valid 10-character PAN (e.g., ABCDE1234F).' });
    }

    await pool.query(
      "UPDATE orders SET pan_verified = 1, escrow_status = IF(escrow_status = 'quarantined', 'held', escrow_status) WHERE id = ?",
      [orderId]
    );

    await logAudit(pool, {
      actorId: req.user.id,
      actorRole: 'finops',
      action: 'AML_PAN_CLEARED',
      entityType: 'orders',
      entityId: orderId,
      details: `Verified PAN (${panNumber.trim().toUpperCase()}) & Form 26AS compliance for high-value order #${orderId}`
    });

    return res.status(200).json({ success: true, message: 'PAN & 26AS verified. High-value order cleared from AML quarantine.' });
  } catch {
    return res.status(500).json({ success: false, message: 'Failed to verify AML PAN.' });
  }
}

/**
 * POST /api/finops/withdrawals/:id/advance
 * Advances 4-step Cash Transit Tracker:
 * 1 (requested) -> 2 (compliance_cleared) -> 3 (bank_transfer_initiated) -> 4 (settled)
 */
async function advanceWithdrawalPayout(req, res) {
  try {
    const withdrawalId = Number(req.params.id);
    const [rows] = await pool.query('SELECT * FROM withdrawals WHERE id = ?', [withdrawalId]);
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Withdrawal record not found.' });
    }

    const w = rows[0];
    if (w.transaction_age_days < 30) {
      return res.status(403).json({
        success: false,
        message: `30-day escrow cooling violation (${w.transaction_age_days}/30 days). Cannot release RTGS/NEFT.`
      });
    }

    const nextStage = Math.min(4, Number(w.transit_stage) + 1);
    const stageStatuses = {
      1: 'requested',
      2: 'compliance_cleared',
      3: 'bank_transfer_initiated',
      4: 'settled'
    };
    const nextStatus = stageStatuses[nextStage];
    const utr = nextStage === 4 ? `UTR${Date.now().toString().slice(-10)}` : w.utr_reference;

    await pool.query(
      'UPDATE withdrawals SET transit_stage = ?, status = ?, utr_reference = ? WHERE id = ?',
      [nextStage, nextStatus, utr, withdrawalId]
    );

    await logAudit(pool, {
      actorId: req.user.id,
      actorRole: 'finops',
      action: 'PAYOUT_STAGE_ADVANCED',
      entityType: 'withdrawals',
      entityId: withdrawalId,
      details: `Withdrawal #${withdrawalId} advanced to Stage ${nextStage}/4 (${nextStatus})${utr ? ' UTR: ' + utr : ''}`
    });

    return res.status(200).json({
      success: true,
      message: `Payout advanced to ${nextStatus.replace(/_/g, ' ')}${utr ? ` (UTR: ${utr})` : ''}.`
    });
  } catch {
    return res.status(500).json({ success: false, message: 'Failed to advance payout stage.' });
  }
}

/**
 * POST /api/finops/returns/:id/refund
 */
async function processReturnRefund(req, res) {
  try {
    const returnId = Number(req.params.id);
    const [rows] = await pool.query('SELECT * FROM return_requests WHERE id = ?', [returnId]);
    if (rows.length === 0) return res.status(404).json({ success: false, message: 'Return request not found.' });

    await pool.query("UPDATE return_requests SET status = 'refunded' WHERE id = ?", [returnId]);
    await pool.query("UPDATE orders SET escrow_status = 'refunded' WHERE id = ?", [rows[0].order_id]);

    await pushNotification(pool, {
      userId: rows[0].buyer_id,
      targetRole: 'buyer',
      type: 'refund',
      title: 'Reverse-Logistics Refund Released',
      message: `FinOps settled ₹${Number(rows[0].refund_amount).toLocaleString('en-IN')} back to your source payment.`
    });

    return res.status(200).json({ success: true, message: 'Reverse-logistics refund settled.' });
  } catch {
    return res.status(500).json({ success: false, message: 'Failed to settle return refund.' });
  }
}

module.exports = {
  getFinopsDashboard,
  enforceFraudAlert,
  verifyAmlPan,
  advanceWithdrawalPayout,
  processReturnRefund
};
