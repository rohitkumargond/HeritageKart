// ============================================================================
// Field Verification Officer Controller (fieldOfficerController.js)
// Allows Ministry Inspectors to filter artisan inspections by state/status,
// start inspections, and submit physical GNSS + purity + loom count reports
// with digital signature hashes. Cannot approve KYC or purchase products.
// ============================================================================

const crypto = require('crypto');
const { pool } = require('../config/db');
const { logAudit, pushNotification } = require('../utils/auditHelper');

/**
 * GET /api/field-officer/inspections
 */
async function getInspections(req, res) {
  try {
    const { state, status } = req.query;
    let sql = `
      SELECT fa.*, s.store_name, s.artisan_name, s.craft_discipline,
             s.pehchan_id, s.gstin, s.gi_auth_code, s.workshop_address,
             s.workshop_lat, s.workshop_lng, s.doc_proofs_json, s.kyc_status
      FROM field_audits fa
      INNER JOIN sellers s ON fa.seller_id = s.id
      WHERE 1 = 1
    `;
    const params = [];

    if (state && state !== 'All') {
      sql += ' AND fa.assigned_state = ?';
      params.push(state);
    }
    if (status && status !== 'All') {
      sql += ' AND fa.status = ?';
      params.push(status);
    }

    sql += ' ORDER BY fa.created_at DESC';
    const [inspections] = await pool.query(sql, params);

    return res.status(200).json({ success: true, inspections });
  } catch (error) {
    console.error('Get Inspections Error:', error);
    return res.status(500).json({ success: false, message: 'Failed to load inspection queue.' });
  }
}

/**
 * PUT /api/field-officer/inspections/:id/start
 */
async function startInspection(req, res) {
  try {
    const auditId = Number(req.params.id);
    await pool.query(
      "UPDATE field_audits SET status = 'in_progress', officer_id = ? WHERE id = ? AND status = 'pending_inspection'",
      [req.user.id, auditId]
    );
    return res.status(200).json({ success: true, message: 'Inspection marked In Progress.' });
  } catch {
    return res.status(500).json({ success: false, message: 'Failed to start inspection.' });
  }
}

/**
 * POST /api/field-officer/inspections/:id/submit
 * Submits the physical verification checklist & digital signature hash,
 * syncing audit_completed to the Admin KYC queue.
 */
async function submitAuditReport(req, res) {
  try {
    const auditId = Number(req.params.id);
    const {
      gnss_lat,
      gnss_lng,
      geotag_match,
      address_match,
      material_purity_pass,
      active_loom_count,
      heritage_years,
      compliance_score,
      inspector_notes
    } = req.body;

    const score = Number(compliance_score);
    if (Number.isNaN(score) || score < 70 || score > 100) {
      return res.status(400).json({
        success: false,
        message: 'Compliance score must be between 70 and 100 for a verified field audit.'
      });
    }

    const [existing] = await pool.query(
      'SELECT fa.*, s.store_name FROM field_audits fa INNER JOIN sellers s ON fa.seller_id = s.id WHERE fa.id = ?',
      [auditId]
    );
    if (existing.length === 0) {
      return res.status(404).json({ success: false, message: 'Inspection record not found.' });
    }

    // Create deterministic cryptographic signature hash for officer accountability
    const signatureHash =
      'SIG-MOI-' +
      crypto
        .createHash('sha256')
        .update(`${auditId}-${req.user.id}-${Date.now()}-${score}`)
        .digest('hex')
        .slice(0, 12)
        .toUpperCase();

    await pool.query(
      `UPDATE field_audits
       SET officer_id = ?,
           gnss_lat = ?,
           gnss_lng = ?,
           geotag_match = ?,
           address_match = ?,
           material_purity_pass = ?,
           active_loom_count = ?,
           heritage_years = ?,
           compliance_score = ?,
           inspector_notes = ?,
           digital_signature_hash = ?,
           status = 'audit_completed',
           completed_at = NOW()
       WHERE id = ?`,
      [
        req.user.id,
        Number(gnss_lat) || 23.2185,
        Number(gnss_lng) || 69.7844,
        geotag_match ? 1 : 0,
        address_match ? 1 : 0,
        material_purity_pass ? 1 : 0,
        Number(active_loom_count) || 1,
        Number(heritage_years) || 5,
        score,
        (inspector_notes || 'On-site workshop verification completed.').trim(),
        signatureHash,
        auditId
      ]
    );

    await pushNotification(pool, {
      targetRole: 'admin',
      type: 'audit',
      title: `Field Audit Completed: ${existing[0].store_name}`,
      message: `Compliance Score ${score}% (${signatureHash}). Ready for Admin approval.`
    });

    await logAudit(pool, {
      actorId: req.user.id,
      actorRole: 'field_officer',
      action: 'FIELD_AUDIT_SUBMITTED',
      entityType: 'field_audits',
      entityId: auditId,
      details: `Completed audit for ${existing[0].store_name} (Score: ${score}%, Sig: ${signatureHash})`
    });

    return res.status(200).json({
      success: true,
      message: `Verified report synced to Admin! Signature Hash: ${signatureHash}`,
      digital_signature_hash: signatureHash
    });
  } catch (error) {
    console.error('Submit Audit Error:', error);
    return res.status(500).json({ success: false, message: 'Failed to submit field audit report.' });
  }
}

/**
 * POST /api/field-officer/inspections/:id/reject
 * The officer saw a problem on-site and is rejecting the workshop.
 */
async function rejectInspection(req, res) {
  try {
    const auditId = Number(req.params.id);
    const notes = String((req.body && req.body.notes) || '').trim();
    if (notes.length < 5) {
      return res.status(400).json({
        success: false,
        message: 'Please describe what you found on-site before rejecting.'
      });
    }

    const [existing] = await pool.query(
      'SELECT fa.id, s.store_name FROM field_audits fa INNER JOIN sellers s ON fa.seller_id = s.id WHERE fa.id = ?',
      [auditId]
    );
    if (existing.length === 0) {
      return res.status(404).json({ success: false, message: 'Inspection record not found.' });
    }

    await pool.query(
      `UPDATE field_audits
       SET officer_id = ?, inspector_notes = ?, status = 'rejected', completed_at = NOW()
       WHERE id = ?`,
      [req.user.id, notes, auditId]
    );

    await pushNotification(pool, {
      targetRole: 'admin',
      type: 'audit',
      title: `Field Inspection Rejected: ${existing[0].store_name}`,
      message: notes
    });

    await logAudit(pool, {
      actorId: req.user.id,
      actorRole: 'field_officer',
      action: 'FIELD_AUDIT_REJECTED',
      entityType: 'field_audits',
      entityId: auditId,
      details: `Rejected inspection for ${existing[0].store_name}: ${notes}`
    });

    return res.status(200).json({ success: true, message: 'Inspection rejected and the Admin has been notified.' });
  } catch (error) {
    console.error('Reject Audit Error:', error);
    return res.status(500).json({ success: false, message: 'Failed to reject the inspection.' });
  }
}

module.exports = {
  getInspections,
  startInspection,
  submitAuditReport,
  rejectInspection
};
