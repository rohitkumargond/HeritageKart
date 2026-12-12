// ============================================================================
// Field Verification Officer Routes (backend/routes/fieldOfficerRoutes.js)
// Strictly Field Officer Only
// ============================================================================

const express = require('express');
const router = express.Router();
const {
  getInspections,
  startInspection,
  submitAuditReport,
  rejectInspection
} = require('../controllers/fieldOfficerController');
const { verifyToken, requireRoles } = require('../middleware/authMiddleware');

router.use(verifyToken, requireRoles('field_officer'));

router.get('/inspections', getInspections);
router.put('/inspections/:id/start', startInspection);
router.post('/inspections/:id/submit', submitAuditReport);
router.post('/inspections/:id/reject', rejectInspection);

module.exports = router;
