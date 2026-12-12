// ============================================================================
// Field Verification Officer Script (frontend/js/field-officer.js)
// Strictly Field Officer Only. Manages on-site inspections: approve with a
// digital signature, or reject with notes. Cannot approve KYC or shop.
// ============================================================================

let pendingRejectId = null;

document.addEventListener('DOMContentLoaded', () => {
  const user = requirePageRole('field_officer');
  if (!user) return;

  loadInspections();
  document.getElementById('foFilterBtn').addEventListener('click', loadInspections);

  document.getElementById('closeAuditModal').addEventListener('click', () => {
    document.getElementById('auditModal').classList.add('hidden');
  });
  document.getElementById('auditModal').addEventListener('click', (e) => {
    if (e.target.id === 'auditModal') e.target.classList.add('hidden');
  });

  document.getElementById('auditSubmitForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const auditId = document.getElementById('auditIdInput').value;
    try {
      const res = await apiRequest(`/field-officer/inspections/${auditId}/submit`, {
        method: 'POST',
        body: JSON.stringify({
          gnss_lat: Number(document.getElementById('foLat').value),
          gnss_lng: Number(document.getElementById('foLng').value),
          geotag_match: document.getElementById('foGeoMatch').checked,
          address_match: document.getElementById('foAddrMatch').checked,
          material_purity_pass: document.getElementById('foPurity').checked,
          active_loom_count: Number(document.getElementById('foLooms').value),
          heritage_years: Number(document.getElementById('foYears').value),
          compliance_score: Number(document.getElementById('foScore').value),
          inspector_notes: document.getElementById('foNotes').value.trim()
        })
      });
      document.getElementById('auditModal').classList.add('hidden');
      showToast('🛰️ ' + res.message);
      loadInspections();
    } catch (err) {
      showAlert('officerAlert', err.message, 'error');
    }
  });

  setupRejectModal();
});

function setupRejectModal() {
  const modal = document.getElementById('rejectModal');
  if (!modal) return;

  document.getElementById('closeRejectModal').onclick = () => {
    modal.classList.add('hidden');
    pendingRejectId = null;
  };
  modal.addEventListener('click', (e) => {
    if (e.target === modal) {
      modal.classList.add('hidden');
      pendingRejectId = null;
    }
  });

  document.getElementById('rejectForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!pendingRejectId) return;
    const notes = document.getElementById('rejectNotes').value.trim();
    if (notes.length < 5) return;
    try {
      const res = await apiRequest(`/field-officer/inspections/${pendingRejectId}/reject`, {
        method: 'POST',
        body: JSON.stringify({ notes })
      });
      showToast('⛔ ' + res.message);
      modal.classList.add('hidden');
      pendingRejectId = null;
      e.target.reset();
      // The audit modal may have been open underneath — close it too.
      document.getElementById('auditModal').classList.add('hidden');
      loadInspections();
    } catch (err) {
      showAlert('officerAlert', err.message, 'error');
    }
  });
}

async function loadInspections() {
  const state = document.getElementById('foStateFilter').value;
  const status = document.getElementById('foStatusFilter').value;
  const container = document.getElementById('inspectionsQueue');

  try {
    const data = await apiRequest(`/field-officer/inspections?state=${encodeURIComponent(state)}&status=${encodeURIComponent(status)}`);
    const list = data.inspections || [];

    if (list.length === 0) {
      container.innerHTML = '<div class="card-panel"><p>No inspections match the selected filters.</p></div>';
      return;
    }

    container.innerHTML = list
      .map((a) => {
        const statusMeta = inspectionStatusMeta(a.status);
        return `
        <div class="card-panel" style="margin-bottom:1.1rem;">
          <div style="display:flex; justify-content:space-between; flex-wrap:wrap; gap:0.5rem;">
            <div>
              <h3 style="margin-bottom:0.2rem;">${escapeHTML(a.store_name)} (${escapeHTML(a.assigned_state)})</h3>
              <p style="font-size:0.86rem; color:var(--muted);">
                Artisan: ${escapeHTML(a.artisan_name)} • Pehchan ID: <strong>${escapeHTML(a.pehchan_id || 'N/A')}</strong> • GI: <strong>${escapeHTML(a.gi_auth_code || 'N/A')}</strong>
              </p>
            </div>
            ${statusChip(a.status, statusMeta.label)}
          </div>

          <p style="font-size:0.88rem; margin:0.65rem 0;">
            📍 Workshop: ${escapeHTML(a.workshop_address)}<br />
            ${
              a.status === 'audit_completed'
                ? `✓ Score: <strong>${a.compliance_score}/100</strong> • Looms: ${a.active_loom_count} • Experience: ${a.heritage_years} yrs • Signature: <code>${escapeHTML(a.digital_signature_hash)}</code>`
                : a.status === 'rejected'
                  ? `⛔ Rejected: ${escapeHTML(a.inspector_notes || 'No notes recorded.')}`
                  : `Notes: ${escapeHTML(a.inspector_notes || 'Pending field visit')}`
            }
          </p>

          <div style="display:flex; gap:0.6rem; flex-wrap:wrap;">
            ${
              a.status === 'pending_inspection'
                ? `<button type="button" class="btn btn-outline btn-sm start-audit-btn" data-id="${a.id}">▶ Start Inspection</button>`
                : ''
            }
            ${
              a.status === 'audit_completed'
                ? ''
                : `<button type="button" class="btn btn-green btn-sm open-audit-btn" data-id="${a.id}" data-store="${escapeHTML(a.store_name)}" data-lat="${a.workshop_lat || 23.2185}" data-lng="${a.workshop_lng || 69.7844}">🛰️ Execute On-Site Audit</button>
                   <button type="button" class="btn btn-danger btn-sm reject-audit-btn" data-id="${a.id}" data-store="${escapeHTML(a.store_name)}">⛔ Reject</button>`
            }
          </div>
        </div>
      `;
      })
      .join('');

    container.querySelectorAll('.start-audit-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          await apiRequest(`/field-officer/inspections/${btn.dataset.id}/start`, { method: 'PUT' });
          showToast('Inspection started.');
          loadInspections();
        } catch (err) {
          showAlert('officerAlert', err.message, 'error');
        }
      });
    });

    container.querySelectorAll('.open-audit-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.getElementById('auditIdInput').value = btn.dataset.id;
        document.getElementById('auditModalTitle').textContent = `Audit: ${btn.dataset.store}`;
        document.getElementById('foLat').value = btn.dataset.lat;
        document.getElementById('foLng').value = btn.dataset.lng;
        document.getElementById('auditModal').classList.remove('hidden');
      });
    });

    container.querySelectorAll('.reject-audit-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        pendingRejectId = Number(btn.dataset.id);
        document.getElementById('rejectTargetLine').textContent = `Inspecting: ${btn.dataset.store}`;
        document.getElementById('rejectModal').classList.remove('hidden');
        document.getElementById('rejectNotes').focus();
      });
    });
  } catch (err) {
    container.innerHTML = `<div class="alert alert-error">${escapeHTML(err.message)}</div>`;
  }
}

function inspectionStatusMeta(status) {
  switch (status) {
    case 'audit_completed':
      return { label: 'Completed' };
    case 'in_progress':
      return { label: 'In Progress' };
    case 'rejected':
      return { label: 'Rejected' };
    default:
      return { label: 'Pending' };
  }
}
