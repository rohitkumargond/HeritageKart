// ============================================================================
// Admin Script (frontend/js/admin.js)
// Strictly Admin Role Only (must sign in via unified login.html).
// Implements two-step KYC approval, License Revocation, Vouchers,
// Gift Cards, Global Broadcasts and Read-Only Audit Logs.
// ============================================================================

document.addEventListener('DOMContentLoaded', () => {
  const user = requirePageRole('admin');
  if (!user) return;

  setupAdminTabs();
  loadAdminDashboard();
  setupAdminForms();
  setupRevokeModal();
  setupResetProject();
  loadAdminBanners();
  setupBannerForm();
  loadAdminStates();
  setupStateForm();
});

function setupAdminTabs() {
  document.querySelectorAll('.portal-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.portal-tab').forEach((t) => t.classList.remove('active'));
      document.querySelectorAll('.tab-panel').forEach((p) => p.classList.add('hidden'));
      tab.classList.add('active');
      document.getElementById(tab.dataset.tab).classList.remove('hidden');
    });
  });
}

async function loadAdminDashboard() {
  try {
    const data = await apiRequest('/admin/dashboard');

    document.getElementById('kpiGmv').textContent = formatINR(data.kpis.totalGMV);
    document.getElementById('kpiEscrow').textContent = formatINR(data.kpis.heldEscrow);
    document.getElementById('kpiSellers').textContent = data.kpis.verifiedSellers;
    document.getElementById('kpiOrders').textContent = data.kpis.totalOrders;

    renderKycQueue(data.sellers || []);
    renderCouponsAndAnnouncements(data.coupons || [], data.announcements || []);
    renderHomeBannerPreview(data.announcements || []);
    renderEscalatedDisputes(data.escalatedTickets || []);
    renderAuditLogs(data.auditLogs || []);
  } catch (err) {
    showAlert('adminAlert', err.message, 'error');
  }
}

function renderKycQueue(sellers) {
  const el = document.getElementById('adminKycList');
  if (!sellers.length) {
    el.innerHTML = '<p style="color:var(--muted);">No sellers registered yet.</p>';
    return;
  }

  el.innerHTML = sellers
    .map((s) => {
      let proofs = [];
      try {
        proofs = JSON.parse(s.doc_proofs_json || '[]');
      } catch {
        proofs = [];
      }
      const hasSubmitted = s.kyc_status !== 'unverified' && proofs.length > 0;
      const statusLabel = s.kyc_status.replace(/_/g, ' ');

      const proofThumbs = proofs.length
        ? `<div style="display:flex; gap:0.6rem; flex-wrap:wrap; margin:0.65rem 0;">
            ${proofs
              .map(
                (url, idx) => `
                <a href="${escapeHTML(resolveImageUrl(url))}" target="_blank" title="Open full proof image ${idx + 1}"
                   style="display:inline-block; border:1px solid var(--border); border-radius:8px; overflow:hidden; background:#fff;">
                  <img src="${escapeHTML(resolveImageUrl(url))}" alt="KYC Proof ${idx + 1}"
                       style="width:88px; height:88px; object-fit:cover; display:block;"
                       onerror="this.onerror=null;this.src='/images/home-decor.svg';" />
                  <span style="display:block; font-size:0.72rem; text-align:center; padding:2px 4px; color:var(--maroon);">Proof #${idx + 1}</span>
                </a>`
              )
              .join('')}
          </div>`
        : `<p style="font-size:0.84rem; color:var(--muted); margin:0.55rem 0;">⏳ Seller has not submitted KYC details and image proofs yet.</p>`;

      return `
        <div style="border:1px solid var(--border); border-radius:12px; padding:1rem; margin-bottom:1rem; background:var(--cream);">
          <div style="display:flex; justify-content:space-between; flex-wrap:wrap; gap:0.5rem;">
            <div>
              <strong>${escapeHTML(s.store_name)}</strong> — ${escapeHTML(s.artisan_name)} (${escapeHTML(s.registered_state)})
              <div style="font-size:0.84rem; color:var(--muted);">
                Pehchan: <strong>${escapeHTML(s.pehchan_id || 'Not Submitted')}</strong> •
                GSTIN: <strong>${escapeHTML(s.gstin || 'Not Submitted')}</strong> •
                Seller ID: <strong>${escapeHTML(s.license_number || 'Issued on approval')}</strong>
              </div>
            </div>
            <div>
              <span class="status-chip"><span class="dot ${statusDotClass(s.kyc_status)}"></span>KYC: ${escapeHTML(statusLabel)}</span>
            </div>
          </div>

          ${proofThumbs}

          <div style="display:flex; gap:0.5rem; flex-wrap:wrap;">
            ${
              s.kyc_status !== 'verified'
                ? `<button type="button" class="btn btn-green btn-sm kyc-approve" data-id="${s.id}" ${hasSubmitted ? '' : 'disabled title="Waiting for seller to submit KYC & proof images"'}>✓ Approve License</button>
                   <button type="button" class="btn btn-outline btn-sm kyc-reject" data-id="${s.id}" ${hasSubmitted ? '' : 'disabled'}>Reject</button>`
                : `<button type="button" class="btn btn-danger btn-sm kyc-revoke" data-id="${s.id}" data-store="${escapeHTML(s.store_name)}">⛔ Revoke License</button>`
            }
          </div>
        </div>
      `;
    })
    .join('');

  el.querySelectorAll('.kyc-approve').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        const res = await apiRequest(`/admin/kyc/${btn.dataset.id}/approve`, { method: 'POST' });
        showToast('🏅 ' + res.message);
        loadAdminDashboard();
      } catch (err) {
        showAlert('adminAlert', err.message, 'error');
      }
    });
  });

  el.querySelectorAll('.kyc-reject').forEach((btn) => {
    btn.addEventListener('click', async () => {
      openConfirmPop('Reject this KYC?', 'The seller will be told their application was not approved.', 'Reject KYC', async () => {
        try {
          const res = await apiRequest(`/admin/kyc/${btn.dataset.id}/reject`, { method: 'POST' });
          showToast(res.message);
          loadAdminDashboard();
        } catch (err) {
          showAlert('adminAlert', err.message, 'error');
        }
      });
    });
  });

  el.querySelectorAll('.kyc-revoke').forEach((btn) => {
    btn.addEventListener('click', () => {
      revokeContext = { sellerId: Number(btn.dataset.id), storeName: btn.dataset.store };
      document.getElementById('revokeTarget').innerHTML = `
        <strong>${escapeHTML(btn.dataset.store)}</strong><br />
        <span style="color:var(--muted);">All of this seller's listings will be locked immediately.</span>
      `;
      document.getElementById('revokeReason').value = '';
      document.getElementById('revokeModal').classList.remove('hidden');
      document.getElementById('revokeReason').focus();
    });
  });
}

// ----------------------------------------------------------------------------
// Revoke License (animated confirmation)
// ----------------------------------------------------------------------------
let revokeContext = null;

function setupRevokeModal() {
  const modal = document.getElementById('revokeModal');
  if (!modal) return;

  document.getElementById('closeRevokeModal').onclick = () => {
    modal.classList.add('hidden');
    revokeContext = null;
  };
  modal.addEventListener('click', (e) => {
    if (e.target === modal) {
      modal.classList.add('hidden');
      revokeContext = null;
    }
  });

  document.getElementById('revokeForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!revokeContext) return;
    const reason = document.getElementById('revokeReason').value.trim();
    if (reason.length < 5) {
      showToast('❌ Give a short reason — the seller will see it.');
      return;
    }

    const card = modal.querySelector('.modal-card');
    card.classList.add('shake');

    try {
      const res = await apiRequest(`/admin/kyc/${revokeContext.sellerId}/revoke`, {
        method: 'POST',
        body: JSON.stringify({ reason })
      });
      card.classList.remove('shake');
      showToast('⛔ ' + res.message);
      modal.classList.add('hidden');
      revokeContext = null;
      loadAdminDashboard();
    } catch (err) {
      card.classList.remove('shake');
      showAlert('adminAlert', err.message, 'error');
    }
  });
}

function renderCouponsAndAnnouncements(coupons, announcements) {
  const cpEl = document.getElementById('adminCouponsList');
  cpEl.innerHTML = coupons
    .map(
      (c) => `
      <div style="display:flex; justify-content:space-between; align-items:center; padding:0.55rem 0; border-bottom:1px solid var(--border);">
        <span><strong>${escapeHTML(c.code)}</strong> (${c.discount_percent}% up to ${formatINR(c.max_discount)})</span>
        <button type="button" class="btn btn-danger btn-sm del-cp-btn" data-id="${c.id}">Delete</button>
      </div>
    `
    )
    .join('');

  cpEl.querySelectorAll('.del-cp-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await apiRequest(`/admin/coupons/${btn.dataset.id}`, { method: 'DELETE' });
      showToast('Voucher deleted.');
      loadAdminDashboard();
    });
  });

  const annEl = document.getElementById('adminAnnouncementsList');
  annEl.innerHTML = announcements
    .map(
      (a) => `
      <div style="padding:0.6rem; border:1px solid var(--border); border-radius:8px; margin-top:0.6rem; background:var(--cream);">
        <strong>${escapeHTML(a.title)}</strong>
        <span class="badge ${a.is_active ? 'badge-verified' : 'badge-danger'}" style="float:right;">${a.is_active ? 'Active' : 'Paused'}</span>
        <p style="font-size:0.82rem; margin-top:0.25rem;">${escapeHTML(a.message)}</p>
        <button type="button" class="btn btn-outline btn-sm tog-ann-btn" data-id="${a.id}" style="margin-top:0.4rem;">Toggle Active</button>
      </div>
    `
    )
    .join('');

  annEl.querySelectorAll('.tog-ann-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await apiRequest(`/admin/announcements/${btn.dataset.id}/toggle`, { method: 'PUT' });
      loadAdminDashboard();
    });
  });
}

function renderHomeBannerPreview(announcements) {
  const preview = document.getElementById('adminBannerPreview');
  const title = document.getElementById('adminBannerTitle');
  const message = document.getElementById('adminBannerMessage');
  const status = document.getElementById('adminBannerStatus');
  if (!preview || !title || !message || !status) return;

  const active = announcements.find((a) => a.is_active);
  if (!active) {
    preview.style.display = 'none';
    return;
  }
  preview.style.display = 'flex';
  title.textContent = active.title || '✨ Celebrate Indian Craftsmanship';
  message.innerHTML = escapeHTML(active.message || '');
  status.textContent = active.is_active ? 'ACTIVE ON HOME PAGE' : 'PAUSED';
  status.style.background = active.is_active ? 'rgba(22, 163, 74, 0.25)' : 'rgba(217, 119, 6, 0.25)';
  status.style.borderColor = active.is_active ? 'rgba(22, 163, 74, 0.5)' : 'rgba(217, 119, 6, 0.5)';
}

function renderEscalatedDisputes(tickets) {
  const el = document.getElementById('adminDisputesList');
  if (tickets.length === 0) {
    el.innerHTML = '<p>No high-priority escalated disputes.</p>';
    return;
  }
  el.innerHTML = tickets
    .map(
      (t) => `
      <div style="border:1px solid var(--border); padding:0.9rem; border-radius:10px; margin-bottom:0.75rem;">
        <strong>${escapeHTML(t.ticket_number)}</strong> (${escapeHTML(t.source_role)} • ${escapeHTML(t.category)})
        <span class="badge badge-danger" style="float:right;">${escapeHTML(t.priority)} | ${escapeHTML(t.status)}</span>
        <p style="font-size:0.88rem; margin-top:0.35rem;">${escapeHTML(t.subject)}</p>
      </div>
    `
    )
    .join('');
}

function renderAuditLogs(logs) {
  document.getElementById('adminAuditBody').innerHTML = logs
    .map(
      (l) => `
      <tr>
        <td>${new Date(l.created_at).toLocaleString('en-IN')}</td>
        <td><span class="badge badge-state">${escapeHTML(l.actor_role)}</span></td>
        <td><strong>${escapeHTML(l.action)}</strong></td>
        <td>${escapeHTML(l.entity_type)} #${escapeHTML(l.entity_id || '-')}</td>
        <td>${escapeHTML(l.details)}</td>
      </tr>
    `
    )
    .join('');
}

function setupAdminForms() {
  document.getElementById('createCouponForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const res = await apiRequest('/admin/coupons', {
        method: 'POST',
        body: JSON.stringify({
          code: document.getElementById('cpCode').value.trim(),
          discount_percent: Number(document.getElementById('cpPct').value),
          max_discount: Number(document.getElementById('cpCap').value),
          min_order_value: Number(document.getElementById('cpMin').value),
          start_date: document.getElementById('cpStart').value,
          expiry_date: document.getElementById('cpExpiry').value
        })
      });
      showToast('🎟️ ' + res.message);
      e.target.reset();
      loadAdminDashboard();
    } catch (err) {
      showAlert('adminAlert', err.message, 'error');
    }
  });

  document.getElementById('createAnnounceForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const res = await apiRequest('/admin/announcements', {
      method: 'POST',
      body: JSON.stringify({
        title: document.getElementById('annTitle').value.trim(),
        message: document.getElementById('annMsg').value.trim(),
        severity: 'promo'
      })
    });
    showToast('📢 ' + res.message);
    e.target.reset();
    loadAdminDashboard();
  });

  document.getElementById('createGiftCardForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const res = await apiRequest('/admin/giftcards', {
      method: 'POST',
      body: JSON.stringify({
        code: document.getElementById('gcCode').value.trim(),
        amount: Number(document.getElementById('gcAmount').value)
      })
    });
    showToast('🎁 ' + res.message);
    e.target.reset();
  });
}

function setupResetProject() {
  const btn = document.getElementById('resetProjectBtn');
  const result = document.getElementById('resetResult');
  if (!btn) return;
  btn.addEventListener('click', async () => {
    if (!confirm('WARNING: This permanently deletes all products, orders, payments and tickets. Users are kept. Continue?')) return;
    btn.disabled = true;
    btn.textContent = 'Resetting…';
    try {
      const res = await apiRequest('/admin/reset', { method: 'POST' });
      result.innerHTML = `<span style="color:var(--dark-green); font-weight:700;">✅ ${res.message}</span>`;
      showToast('🔄 ' + res.message);
      setTimeout(() => loadAdminDashboard(), 600);
    } catch (err) {
      result.innerHTML = `<span style="color:#B91C1C; font-weight:700;">❌ ${escapeHTML(err.message)}</span>`;
      showToast('❌ Reset failed: ' + err.message);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Clear Products & Transactions';
    }
  });
}

// ---------------------------------------------------------------------------
// Home Page Banners (edit big promo banners shown on the storefront)
// ---------------------------------------------------------------------------
let editingBannerId = null;

async function loadAdminBanners() {
  const el = document.getElementById('adminBannersList');
  if (!el) return;
  try {
    const data = await apiRequest('/admin/banners');
    renderAdminBanners(data.banners || []);
  } catch (err) {
    el.innerHTML = `<p style="color:var(--muted);">${escapeHTML(err.message)}</p>`;
  }
}

function renderAdminBanners(banners) {
  const el = document.getElementById('adminBannersList');
  if (!el) return;
  if (banners.length === 0) {
    el.innerHTML = '<p style="color:var(--muted);">No banners yet. Add one above.</p>';
    return;
  }
  el.innerHTML = banners
    .map((b) => `
      <div class="banner-admin-row">
        <img src="${escapeHTML(b.image)}" alt="${escapeHTML(b.title)}" onerror="this.onerror=null;this.src='/images/home-decor.svg';" />
        <div class="banner-admin-info">
          <strong>${escapeHTML(b.title)}</strong>
          <span class="badge ${b.is_active ? 'badge-verified' : 'badge-danger'}">${b.is_active ? 'Active' : 'Paused'}</span>
          <p>${escapeHTML(b.badge || '')} ${b.subtitle ? '• ' + escapeHTML(b.subtitle) : ''} ${b.price_text ? '• ' + escapeHTML(b.price_text) : ''}</p>
        </div>
        <div class="banner-admin-actions">
          <button type="button" class="btn btn-outline btn-sm bn-toggle" data-id="${b.id}">${b.is_active ? 'Pause' : 'Activate'}</button>
          <button type="button" class="btn btn-secondary btn-sm bn-edit" data-id="${b.id}" data-b='${escapeHTML(JSON.stringify(b))}'>Edit</button>
          <button type="button" class="btn btn-danger btn-sm bn-del" data-id="${b.id}">Delete</button>
        </div>
      </div>
    `)
    .join('');

  el.querySelectorAll('.bn-toggle').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await apiRequest(`/admin/banners/${btn.dataset.id}/toggle`, { method: 'PUT' });
      loadAdminBanners();
    });
  });
  el.querySelectorAll('.bn-del').forEach((btn) => {
    btn.addEventListener('click', () => {
      openConfirmPop('Delete this banner?', 'It will be removed from the home page.', 'Delete', async () => {
        await apiRequest(`/admin/banners/${btn.dataset.id}`, { method: 'DELETE' });
        showToast('🗑️ Banner removed.');
        loadAdminBanners();
      });
    });
  });
  el.querySelectorAll('.bn-edit').forEach((btn) => {
    btn.addEventListener('click', () => {
      const b = JSON.parse(btn.dataset.b);
      editingBannerId = b.id;
      const set = (id, v) => { const e = document.getElementById(id); if (e) e.value = v || ''; };
      set('bnBadge', b.badge); set('bnTitle', b.title); set('bnSubtitle', b.subtitle);
      set('bnPrice', b.price_text); set('bnImage', b.image); set('bnLink', b.link); set('bnTheme', b.theme);
      const pv = document.getElementById('bnImagePreview');
      if (pv) pv.src = b.image || '/images/home-decor.svg';
      document.getElementById('bnSubmitBtn').textContent = 'Update Banner';
      document.getElementById('bnCancelBtn').classList.remove('hidden');
      document.getElementById('bnTitle').scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  });
}

function setupBannerForm() {
  const form = document.getElementById('bannerForm');
  if (!form) return;
  const fileInput = document.getElementById('bnImageFile');
  const cancelBtn = document.getElementById('bnCancelBtn');
  const imageInput = document.getElementById('bnImage');
  const preview = document.getElementById('bnImagePreview');
  const removeBtn = document.getElementById('bnRemoveImg');

  const showPreview = (src) => {
    if (preview) preview.src = src || '/images/home-decor.svg';
  };
  imageInput?.addEventListener('input', () => showPreview(imageInput.value.trim()));
  fileInput?.addEventListener('change', () => {
    const f = fileInput.files[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = (ev) => showPreview(ev.target.result);
    reader.readAsDataURL(f);
  });
  removeBtn?.addEventListener('click', () => {
    if (fileInput) fileInput.value = '';
    if (imageInput) imageInput.value = '/images/home-decor.svg';
    showPreview('/images/home-decor.svg');
    showToast('🖼️ Image removed — default will be used.');
  });

  cancelBtn?.addEventListener('click', () => resetBannerForm());

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      let imageUrl = document.getElementById('bnImage').value.trim() || '/images/home-decor.svg';
      const file = fileInput.files[0];
      if (file) {
        const fd = new FormData();
        fd.append('image', await shrinkImage(file, 1600));
        const up = await fetch(`${API_BASE_URL}/admin/upload-banner-image`, {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + getAuthToken() },
          body: fd
        });
        const uj = await up.json();
        if (!up.ok || !uj.success) throw new Error(uj.message || 'Image upload failed.');
        imageUrl = uj.imageUrl;
      }
      const payload = {
        badge: document.getElementById('bnBadge').value.trim(),
        title: document.getElementById('bnTitle').value.trim(),
        subtitle: document.getElementById('bnSubtitle').value.trim(),
        price_text: document.getElementById('bnPrice').value.trim(),
        image: imageUrl,
        link: document.getElementById('bnLink').value.trim() || 'products.html',
        theme: document.getElementById('bnTheme').value
      };
      if (editingBannerId) {
        const res = await apiRequest(`/admin/banners/${editingBannerId}`, { method: 'PUT', body: JSON.stringify(payload) });
        showToast('✅ ' + res.message);
      } else {
        const res = await apiRequest('/admin/banners', { method: 'POST', body: JSON.stringify(payload) });
        showToast('🖼️ ' + res.message);
      }
      resetBannerForm();
      loadAdminBanners();
    } catch (err) {
      showAlert('adminAlert', err.message, 'error');
    }
  });
}

// ---------------------------------------------------------------------------
// Admin-managed states
// ---------------------------------------------------------------------------
async function loadAdminStates() {
  const el = document.getElementById('adminStatesList');
  if (!el) return;
  try {
    const data = await apiRequest('/admin/states');
    const states = data.states || [];
    if (states.length === 0) {
      el.innerHTML = '<p style="color:var(--muted);">No states configured yet.</p>';
      return;
    }
    el.innerHTML = `<div class="state-admin-grid">${states
      .map((s) => `
        <div class="state-admin-chip">
          <span>${escapeHTML(s.name)}</span>
          <button type="button" class="btn btn-danger btn-sm state-del" data-id="${s.id}" data-name="${escapeHTML(s.name)}" title="Remove">✕</button>
        </div>
      `)
      .join('')}</div>`;
    el.querySelectorAll('.state-del').forEach((btn) => {
      btn.addEventListener('click', () => {
        openConfirmPop(`Remove "${btn.dataset.name}"?`, 'New sellers will no longer be able to select this state.', 'Remove', async () => {
          const res = await apiRequest(`/admin/states/${btn.dataset.id}`, { method: 'DELETE' });
          showToast('🗺️ ' + res.message);
          loadAdminStates();
        });
      });
    });
  } catch (err) {
    el.innerHTML = `<p style="color:var(--muted);">${escapeHTML(err.message)}</p>`;
  }
}

function setupStateForm() {
  const form = document.getElementById('stateForm');
  if (!form) return;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = document.getElementById('stateNameInput');
    const name = input.value.trim();
    if (!name) return;
    try {
      const res = await apiRequest('/admin/states', { method: 'POST', body: JSON.stringify({ name }) });
      showToast('🗺️ ' + res.message);
      input.value = '';
      input.focus();
      loadAdminStates();
    } catch (err) {
      showAlert('adminAlert', err.message, 'error');
    }
  });
}

function resetBannerForm() {
  editingBannerId = null;
  const form = document.getElementById('bannerForm');
  if (form) form.reset();
  const fileInput = document.getElementById('bnImageFile');
  if (fileInput) fileInput.value = '';
  const img = document.getElementById('bnImage');
  if (img) img.value = '/images/home-decor.svg';
  const link = document.getElementById('bnLink');
  if (link) link.value = 'products.html';
  const btn = document.getElementById('bnSubmitBtn');
  if (btn) btn.textContent = 'Add Banner';
  document.getElementById('bnCancelBtn')?.classList.add('hidden');
}

document.getElementById('setPasswordForm')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target;
  try {
    const res = await apiRequest('/admin/users/password', {
      method: 'POST',
      body: JSON.stringify({ email: form.email.value.trim(), password: form.password.value })
    });
    showToast('🔑 ' + res.message);
    form.reset();
  } catch (err) {
    showToast('❌ ' + err.message);
  }
});

document.getElementById('saleForm')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const res = await apiRequest('/admin/sale', { method: 'POST', body: JSON.stringify({ percent: Number(e.target.percent.value) }) });
    showToast('🎉 ' + res.message);
  } catch (err) {
    showToast('❌ ' + err.message);
  }
});

async function loadDeliveries() {
  const box = document.getElementById('deliveryList');
  if (!box) return;
  try {
    const { orders } = await apiRequest('/admin/deliveries');
    box.innerHTML = orders.map((o) => `
      <p>${escapeHTML(o.order_code)} • ${formatINR(o.total_amount)}
        <button type="button" class="btn btn-green btn-sm" data-id="${o.id}">✓ Mark Delivered</button></p>`).join('')
      || '<p>No orders are out for delivery.</p>';
    box.querySelectorAll('button').forEach((btn) => btn.addEventListener('click', async () => {
      try {
        const res = await apiRequest(`/admin/orders/${btn.dataset.id}/status`, {
          method: 'PUT',
          body: JSON.stringify({ order_status: 'Delivered' })
        });
        showToast('✅ ' + res.message);
        loadDeliveries();
      } catch (err) {
        showToast('❌ ' + err.message);
      }
    }));
  } catch (err) {
    box.textContent = err.message;
  }
}
document.addEventListener('DOMContentLoaded', loadDeliveries);

// Banner picker: state, then category, then product
async function setupBannerPicker() {
  const [auto, state, category, list, add] = ['bnAuto', 'bnState', 'bnCategory', 'bnProduct', 'bnAdd']
    .map((id) => document.getElementById(id));
  if (!add) return;
  const fill = (el, first, items) => {
    el.innerHTML = first + items.map(([v, t]) => `<option value="${escapeHTML(String(v))}">${escapeHTML(t)}</option>`).join('');
  };
  try {
    const { products } = await apiRequest('/products');
    apiRequest('/banner-auto').then((r) => { auto.checked = r.on; }).catch(() => {});
    const unique = (rows, key) => [...new Set(rows.map((p) => p[key]))].sort().map((v) => [v, v]);
    fill(state, '<option value="">1. Choose state</option>', unique(products, 'state'));
    state.addEventListener('change', () => {
      fill(category, '<option value="">2. Choose category</option>', unique(products.filter((p) => p.state === state.value), 'category'));
      category.disabled = !state.value;
      list.innerHTML = '';
      list.disabled = add.disabled = true;
    });
    category.addEventListener('change', () => {
      const found = products.filter((p) => p.state === state.value && p.category === category.value);
      fill(list, '', found.map((p) => [p.id, `${p.name} (${formatINR(p.price)})`]));
      list.disabled = !found.length;
      list.selectedIndex = found.length ? 0 : -1; // first product is ready to add
      add.disabled = !found.length;
    });
    list.addEventListener('change', () => { add.disabled = !list.value; });
    add.addEventListener('click', async () => {
      const p = products.find((x) => x.id === Number(list.value));
      try {
        await apiRequest('/admin/banners', {
          method: 'POST',
          body: JSON.stringify({
            badge: '✦ HANDCRAFTED IN INDIA', title: p.name, subtitle: `${p.category} • ${p.state}`,
            price_text: `From ${formatINR(p.price)}`, image: p.image,
            link: `product-details.html?id=${p.id}`, theme: 'maroon'
          })
        });
        showToast('✅ Added to the home banner.');
        loadAdminBanners();
      } catch (err) {
        showToast('❌ ' + err.message);
      }
    });
    auto.addEventListener('change', async () => {
      try {
        const res = await apiRequest('/admin/banner-auto', { method: 'POST', body: JSON.stringify({ on: auto.checked }) });
        showToast('✅ ' + res.message);
      } catch (err) {
        showToast('❌ ' + err.message);
      }
    });
  } catch (err) {
    showToast('❌ ' + err.message);
  }
}
document.addEventListener('DOMContentLoaded', setupBannerPicker);
