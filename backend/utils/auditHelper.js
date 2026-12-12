// ============================================================================
// Audit & Notification Helper (backend/utils/auditHelper.js)
// Records immutable compliance audit trails and cross-role notifications.
// ============================================================================

const { pool } = require('../config/db');

/**
 * Inserts an immutable event into audit_logs.
 */
async function logAudit(dbConn, { actorId = null, actorRole, action, entityType, entityId = null, details }) {
  const executor = dbConn || pool;
  try {
    await executor.query(
      'INSERT INTO audit_logs (actor_id, actor_role, action, entity_type, entity_id, details) VALUES (?, ?, ?, ?, ?, ?)',
      [actorId, actorRole, action, entityType, entityId ? String(entityId) : null, details]
    );
  } catch (err) {
    console.warn('Audit log write skipped:', err.message);
  }
}

/**
 * Creates a system notification targeted to a user ID or an entire role.
 */
async function pushNotification(dbConn, { userId = null, targetRole = null, type, title, message }) {
  const executor = dbConn || pool;
  try {
    await executor.query(
      'INSERT INTO notifications (user_id, target_role, type, title, message) VALUES (?, ?, ?, ?, ?)',
      [userId, targetRole, type, title, message]
    );
  } catch (err) {
    console.warn('Notification write skipped:', err.message);
  }
}

module.exports = {
  logAudit,
  pushNotification
};

// Saves a demo payment attempt and notifies FinOps with the buyer's name
module.exports.recordPayment = async (db, { user, amount, method, status, reference = '', reason = '' }) => {
  await db.query(
    'INSERT INTO payment_transactions (user_id, amount, method, status, reference, reason) VALUES (?, ?, ?, ?, ?, ?)',
    [user.id, amount, method, status, reference, reason]
  );
  await module.exports.pushNotification(db, {
    targetRole: 'finops',
    type: 'payment',
    title: `Payment ${status}: ${user.name}`.slice(0, 140),
    message: `${user.name} • ${method} • ₹${amount} ${reason || reference}`
  });
};
