// ============================================================================
// Enterprise Role-Based Access Control Middleware (authMiddleware.js)
// Enforces JWT verification, blocked-account checks, optional guest context,
// and strict role isolation across all 7 access levels.
// ============================================================================

const jwt = require('jsonwebtoken');
const { pool } = require('../config/db');

const JWT_SECRET = process.env.JWT_SECRET || 'heritagekart_super_secret_key_2026';

/**
 * Loads fresh user record from MySQL so blocked status or role changes
 * take effect immediately without waiting for JWT expiry.
 */
async function loadAuthenticatedUser(token) {
  const decoded = jwt.verify(token, JWT_SECRET);
  const [rows] = await pool.query(
    'SELECT id, name, email, phone, address, role, state_of_origin, is_blocked FROM users WHERE id = ?',
    [decoded.id]
  );
  if (rows.length === 0) return null;
  return rows[0];
}

/**
 * Middleware: verifyToken
 * Blocks unauthenticated Guests with 401 and blocked accounts with 403.
 */
async function verifyToken(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({
      success: false,
      message: 'Authentication required. Please sign in to continue.'
    });
  }

  const token = authHeader.split(' ')[1];
  try {
    const user = await loadAuthenticatedUser(token);
    if (!user) {
      return res.status(401).json({ success: false, message: 'Account not found. Please log in again.' });
    }
    if (user.is_blocked) {
      return res.status(403).json({
        success: false,
        message: 'This account has been frozen by FinOps Security. Contact Support.'
      });
    }
    req.user = user;
    next();
  } catch (error) {
    return res.status(401).json({
      success: false,
      message: 'Session expired or invalid token. Please log in again.'
    });
  }
}

/**
 * Middleware: optionalAuth
 * Populates req.user if a valid token is sent; otherwise lets Guest pass.
 */
async function optionalAuth(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    req.user = null;
    return next();
  }
  try {
    const user = await loadAuthenticatedUser(authHeader.split(' ')[1]);
    req.user = user && !user.is_blocked ? user : null;
  } catch {
    req.user = null;
  }
  next();
}

/**
 * Middleware Factory: requireRoles(...allowedRoles)
 * Enforces strict role isolation across buyer, seller, field_officer,
 * admin, support, and finops portals.
 */
function requireRoles(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user || !allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: `Access denied. Required role: ${allowedRoles.join(' or ')}.`
      });
    }
    next();
  };
}

// Backward-compatible alias for admin checks
const requireAdmin = requireRoles('admin');

module.exports = {
  verifyToken,
  optionalAuth,
  requireRoles,
  requireAdmin
};
