// ============================================================================
// Customer Support & Dispute Routes (backend/routes/supportRoutes.js)
// ============================================================================

const express = require('express');
const router = express.Router();
const {
  createTicket,
  getMyTickets,
  getSupportQueue,
  replyToTicket,
  updateTicketStatus,
  issueEscrowRefund
} = require('../controllers/supportController');
const { verifyToken, requireRoles } = require('../middleware/authMiddleware');

router.use(verifyToken);

// Buyers & Sellers can raise tickets and view their own ticket threads
router.post('/tickets', requireRoles('buyer', 'seller'), createTicket);
router.get('/my-tickets', requireRoles('buyer', 'seller'), getMyTickets);

// Unified real-time queue for Customer Support Specialist (and read visibility for Admin)
router.get('/queue', requireRoles('support', 'admin'), getSupportQueue);
router.post('/tickets/:id/reply', requireRoles('buyer', 'seller', 'support', 'admin'), replyToTicket);
router.put('/tickets/:id/status', requireRoles('support'), updateTicketStatus);
router.post('/tickets/:id/refund', requireRoles('support', 'finops'), issueEscrowRefund);

module.exports = router;
