// ============================================================================
// Seller Portal Script (frontend/js/seller.js)
// Enforces View-Only Mode when unverified, Geographic Origin Lock, NEW badge
// management, Order Processing, Returns (with product image) & Payouts.
// ============================================================================

let sellerStateCache = null;
let sellerReturnsCache = [];
let pendingReject = null;

document.addEventListener('DOMContentLoaded', () => {
  const user = requirePageRole('seller');
  if (!user) return;

  setupSellerTabs();
  loadSellerDashboard();
  loadSellerTickets();
  setupSellerForms();
  setupRejectReturnModal();
});

function setupSellerTabs() {
  document.querySelectorAll('.portal-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.portal-tab').forEach((t) => t.classList.remove('active'));
      document.querySelectorAll('.tab-panel').forEach((p) => p.classList.add('hidden'));
      tab.classList.add('active');
      document.getElementById(tab.dataset.tab).classList.remove('hidden');
      animateHSteps(document.getElementById(tab.dataset.tab));
    });
  });
}

async function loadSellerDashboard() {
  try {
    const data = await apiRequest('/seller/dashboard');
    const s = data.seller;
    sellerStateCache = s;

    document.getElementById('sellerBannerTitle').textContent = s.store_name;
    document.getElementById('sellerBannerMeta').textContent =
      `Artisan: ${s.artisan_name} • Origin: ${s.registered_state} • Craft: ${s.craft_discipline}`;

    document.getElementById('statKyc').textContent = s.kyc_status.replace(/_/g, ' ').toUpperCase();
    document.getElementById('statGross').textContent = formatINR(s.gross_revenue);
    document.getElementById('statTds').textContent = formatINR(s.tds_deducted);
    document.getElementById('statWithdrawable').textContent = formatINR(s.withdrawable_balance);

    document.getElementById('kycArtisan').value = s.artisan_name || '';
    document.getElementById('kycStore').value = s.store_name || '';
    document.getElementById('kycPehchan').value = s.pehchan_id || '';
    document.getElementById('kycGstin').value = s.gstin || '';
    document.getElementById('kycAddress').value = s.workshop_address || '';

    const isVerified = s.kyc_status === 'verified';

    // View-Only Enforcement Banner when not verified
    const viewOnly = document.getElementById('viewOnlyBanner');
    const publishBtn = document.getElementById('publishProductBtn');
    if (!isVerified) {
      viewOnly.classList.remove('hidden');
      viewOnly.innerHTML = {
        unverified: '🔒 <strong>KYC not submitted:</strong> upload your documents in the KYC tab.',
        pending_verification: '⏳ <strong>Under review:</strong> your KYC is locked until the Admin decides.',
        rejected: '❌ <strong>KYC rejected:</strong> correct your details in the KYC tab and resubmit.',
        revoked: '🔒 <strong>License revoked:</strong> please contact Support.'
      }[s.kyc_status] || '';
      publishBtn.disabled = true;


    } else {
      viewOnly.classList.add('hidden');
      publishBtn.disabled = false;
    }

    // Lock the KYC form while under review, once approved, or after revocation.
    const kycLocked = ['pending_verification', 'verified', 'revoked'].includes(s.kyc_status);
    document.querySelectorAll('#kycSubmitForm input, #kycSubmitForm textarea, #kycSubmitForm button')
      .forEach((el) => { el.disabled = kycLocked; });

    // Certificate card (only reachable via deep link when not verified)
    const certEl = document.getElementById('licenseCertPanel');
    if (data.certificate) {
      certEl.innerHTML = `
        <div style="border:3px double var(--gold); padding:1.4rem; border-radius:14px; background:linear-gradient(135deg,#FFFDF7,#F7EAD2); text-align:center;">
          <div style="font-size:2rem;">🏅</div>
          <h2 style="margin-bottom:0.35rem;">Seller Certificate</h2>
          <p style="font-size:0.86rem; color:var(--dark-green); font-weight:700;">VERIFIED SELLER</p>
          <hr style="margin:0.8rem 0; border-color:var(--gold);" />
          <p><strong>Seller ID:</strong> ${escapeHTML(data.certificate.license_number)}</p>
          <p><strong>Store:</strong> ${escapeHTML(data.certificate.store_name)}</p>
          <p><strong>Artisan:</strong> ${escapeHTML(data.certificate.artisan_name)}</p>
          <p><strong>Origin State:</strong> ${escapeHTML(data.certificate.registered_state)}</p>
        </div>
      `;
    } else if (certEl) {
      certEl.innerHTML = `
        <div style="text-align:center; padding:2rem;">
          <div style="font-size:2.2rem;">🔒</div>
          <h3>Certificate Locked</h3>
          <p style="color:var(--muted); margin-top:0.4rem;">
            Your Seller ID is issued automatically when the Admin approves your KYC.
          </p>
        </div>
      `;
    }

    // Payout cooling info
    const days = data.coolingDaysElapsed || 0;
    document.getElementById('coolingGateInfo').innerHTML =
      days >= 30
        ? `✓ <strong>Ready to withdraw (${days}/30 days):</strong> 1% TDS applies.`
        : `⏳ <strong>Hold period (${days}/30 days):</strong> payouts unlock 30 days after delivery.`;

    renderSellerProducts(data.products || []);
    renderSellerOrders(data.orders || []);
    renderSellerReturns(data.returns || []);
    renderWithdrawals(data.withdrawals || []);
    animateHSteps(document);
  } catch (err) {
    showAlert('sellerAlert', err.message, 'error');
  }
}

// ----------------------------------------------------------------------------
// My Listed Products (with image + fixed dispatch cutoff cell)
// ----------------------------------------------------------------------------
function renderSellerProducts(products) {
  const tbody = document.getElementById('sellerProductsTable');
  if (products.length === 0) {
    tbody.innerHTML = '<tr><td colspan="7">No products listed yet.</td></tr>';
    return;
  }
  tbody.innerHTML = products
    .map(
      (p) => `
      <tr>
        <td>
          <div class="cell-product">
            <img src="${escapeHTML(p.image)}" alt="${escapeHTML(p.name)}" class="zoomable" data-full="${escapeHTML(p.image)}" title="Click to enlarge" onerror="this.onerror=null;this.src='/images/home-decor.svg';" />
            <strong>${escapeHTML(p.name)}</strong>
          </div>
          <div style="display:grid; gap:0.35rem; margin-top:0.4rem; min-width:180px;">
            <select class="form-control edit-category" data-id="${p.id}" aria-label="Category">${categoryOptions(p.category)}</select>
            <label style="font-size:0.75rem;">Change photo <input type="file" class="edit-image" data-id="${p.id}" accept="image/*" /></label>
          </div>
        </td>
        <td>${escapeHTML(p.state)}</td>
        <td>
          <input type="number" class="form-control edit-price" data-id="${p.id}" value="${p.price}" style="width:95px; min-height:34px;" />
          <small style="color:var(--muted);">MRP: ${formatINR(p.mrp)}</small>
        </td>
        <td><input type="number" class="form-control edit-stock" data-id="${p.id}" value="${p.stock}" style="width:75px; min-height:34px;" /></td>
        <td>
          <div class="cutoff-cell">
            <input type="number" class="form-control edit-hours" data-id="${p.id}" value="${p.dispatch_hours}" min="1" />
            <span>h</span>
            <input type="number" class="form-control edit-minutes" data-id="${p.id}" value="${p.dispatch_minutes || 0}" min="0" max="59" />
            <span>m</span>
          </div>
        </td>
        <td>
          
          ${p.is_locked ? '<span class="badge badge-danger">Locked</span>' : ''}
        </td>
        <td style="display:flex; gap:0.4rem;">
          <button type="button" class="btn btn-green btn-sm save-inv-btn" data-id="${p.id}">Sync</button>
          <button type="button" class="btn btn-danger btn-sm del-inv-btn" data-id="${p.id}">Delete</button>
        </td>
      </tr>
    `
    )
    .join('');

  tbody.querySelectorAll('.zoomable').forEach((img) => {
    img.addEventListener('click', () => openImageZoom(img.dataset.full, img.alt));
  });

  tbody.querySelectorAll('.save-inv-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.id;
      const price = Number(tbody.querySelector(`.edit-price[data-id="${id}"]`).value);
      const stock = Number(tbody.querySelector(`.edit-stock[data-id="${id}"]`).value);
      const dispatch_hours = Number(tbody.querySelector(`.edit-hours[data-id="${id}"]`).value);
      const dispatch_minutes = Number(tbody.querySelector(`.edit-minutes[data-id="${id}"]`).value);
      const category = tbody.querySelector(`.edit-category[data-id="${id}"]`).value || undefined;
      const file = tbody.querySelector(`.edit-image[data-id="${id}"]`).files[0];
      try {
        const image = file ? await uploadProductPhoto(file) : undefined;
        const res = await apiRequest(`/seller/products/${id}`, {
          method: 'PUT',
          body: JSON.stringify({ price, stock, dispatch_hours, dispatch_minutes, category, image })
        });
        showToast('✅ ' + res.message);
        if (image) loadSellerDashboard();
      } catch (err) {
        showToast('❌ ' + err.message);
      }
    });
  });

  tbody.querySelectorAll('.del-inv-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      openConfirmPop('Delete this product?', 'This listing will be removed from your catalog permanently.', 'Delete', async () => {
        try {
          await apiRequest(`/seller/products/${btn.dataset.id}`, { method: 'DELETE' });
          showToast('🗑️ Product deleted.');
          loadSellerDashboard();
        } catch (err) {
          showToast('❌ ' + err.message);
        }
      });
    });
  });
}

/** Simple full-size image zoom (replaces browser prompt/confirm patterns). */
function openImageZoom(src, alt) {
  document.querySelectorAll('.img-zoom-backdrop').forEach((n) => n.remove());
  const back = document.createElement('div');
  back.className = 'modal-backdrop img-zoom-backdrop';
  back.innerHTML = `
    <div class="modal-card" style="max-width:560px; text-align:center;">
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:0.8rem;">
        <h3>${escapeHTML(alt || 'Product image')}</h3>
        <button type="button" class="btn btn-outline btn-sm" data-close>✕</button>
      </div>
      <img src="${escapeHTML(src)}" alt="${escapeHTML(alt || '')}" style="width:100%; border-radius:12px; border:1px solid var(--border);" />
    </div>
  `;
  document.body.appendChild(back);
  const close = () => back.remove();
  back.querySelector('[data-close]').addEventListener('click', close);
  back.addEventListener('click', (e) => {
    if (e.target === back) close();
  });
}

// ----------------------------------------------------------------------------
// Incoming Orders
// ----------------------------------------------------------------------------
function renderSellerOrders(orders) {
  const listEl = document.getElementById('sellerOrdersList');
  if (orders.length === 0) {
    listEl.innerHTML = '<p style="color:var(--muted);">No incoming orders yet.</p>';
    return;
  }

  listEl.innerHTML = orders
    .map(
      (o) => `
      <div style="border:1px solid var(--border); border-radius:10px; padding:1rem; margin-bottom:0.9rem; background:var(--cream);">
        <div style="display:flex; justify-content:space-between; flex-wrap:wrap; gap:0.5rem;">
          <strong>${escapeHTML(o.order_code)} — Buyer: ${escapeHTML(o.buyer_name)}</strong>
          <div style="display:flex; gap:0.45rem; flex-wrap:wrap;">
            ${statusChip(o.seller_fulfillment_status, 'Fulfillment: ' + o.seller_fulfillment_status)}
            <span class="status-chip"><span class="dot ${o.order_status === 'Cancelled' ? 'dot-red' : o.order_status === 'Delivered' ? 'dot-green' : 'dot-amber'}"></span>${escapeHTML(o.order_status)}</span>
          </div>
        </div>
        <p style="font-size:0.86rem; margin:0.45rem 0;">
          ${(o.items || []).map((i) => `${escapeHTML(i.product_name)} × ${i.quantity}`).join(', ')}
        </p>
        ${
          o.seller_fulfillment_status === 'new'
            ? `
          <div style="display:flex; gap:0.5rem; margin-top:0.6rem; flex-wrap:wrap;">
            <button type="button" class="btn btn-green btn-sm process-ord-btn" data-id="${o.id}">✓ Process &amp; Pack Order</button>
            <button type="button" class="btn btn-danger btn-sm cancel-ord-btn" data-id="${o.id}" data-code="${escapeHTML(o.order_code)}">✕ Cancel</button>
          </div>
        `
            : `<small style="color:var(--muted);">${o.cancellation_reason ? 'Cancel reason: ' + escapeHTML(o.cancellation_reason) : 'Fulfillment handled.'}</small>
            ${o.order_status === 'Processed' ? `<button type="button" class="btn btn-green btn-sm advance-ord-btn" data-id="${o.id}" data-next="Dispatched">🚚 Mark Dispatched</button>` : ''}
            ${o.order_status === 'Dispatched' ? `<button type="button" class="btn btn-green btn-sm advance-ord-btn" data-id="${o.id}" data-next="Out for Delivery">🛵 Out for Delivery</button>` : ''}`
        }
      </div>
    `
    )
    .join('');

  listEl.querySelectorAll('.process-ord-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        const res = await apiRequest(`/seller/orders/${btn.dataset.id}/process`, { method: 'POST' });
        showToast('✅ ' + res.message);
        loadSellerDashboard();
      } catch (err) {
        showToast('❌ ' + err.message);
      }
    });
  });

  listEl.querySelectorAll('.advance-ord-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        const res = await apiRequest(`/seller/orders/${btn.dataset.id}/advance`, {
          method: 'POST',
          body: JSON.stringify({ status: btn.dataset.next })
        });
        showToast('✅ ' + res.message);
        loadSellerDashboard();
      } catch (err) {
        showToast('❌ ' + err.message);
      }
    });
  });

  listEl.querySelectorAll('.cancel-ord-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      openConfirmPop(
        `Cancel Order ${btn.dataset.code}?`,
        'A support ticket will be raised automatically to explain the cancellation to the buyer.',
        'Cancel order',
        async () => {
          try {
            const res = await apiRequest(`/seller/orders/${btn.dataset.id}/cancel`, {
              method: 'POST',
              body: JSON.stringify({ reason: 'Cancelled by seller before processing.' })
            });
            showToast('⚠️ ' + res.message);
            loadSellerDashboard();
          } catch (err) {
            showToast('❌ ' + err.message);
          }
        }
      );
    });
  });
}

// ----------------------------------------------------------------------------
// Return Requests — product image shown before you can reject
// ----------------------------------------------------------------------------
function renderSellerReturns(returns) {
  const el = document.getElementById('sellerReturnsList');
  sellerReturnsCache = returns;
  if (returns.length === 0) {
    el.innerHTML = '<p style="color:var(--muted);">No buyer return requests.</p>';
    return;
  }
  el.innerHTML = returns
    .map(
      (r) => `
      <div class="return-card">
        <img src="${escapeHTML(r.product_image || '/images/home-decor.svg')}" alt="${escapeHTML(r.product_name)}" class="zoomable" data-full="${escapeHTML(r.product_image || '/images/home-decor.svg')}" title="Click to enlarge" onerror="this.onerror=null;this.src='/images/home-decor.svg';" />
        <div style="flex:1; min-width:0;">
          <div style="display:flex; justify-content:space-between; gap:0.5rem; flex-wrap:wrap; align-items:center;">
            <strong>${escapeHTML(r.order_code)} — ${escapeHTML(r.product_name)}</strong>
            ${statusChip(r.status)}
          </div>
          <p style="font-size:0.88rem; margin:0.4rem 0;">Buyer (${escapeHTML(r.buyer_name)}): "${escapeHTML(r.reason)}"</p>
          ${r.rejection_reason ? `<p style="font-size:0.82rem; color:var(--muted);">Your note: ${escapeHTML(r.rejection_reason)}</p>` : ''}
          ${
            r.status === 'pending'
              ? `
            <div style="display:flex; gap:0.5rem; flex-wrap:wrap;">
              <button type="button" class="btn btn-green btn-sm ret-accept" data-id="${r.id}">Accept &amp; Refund</button>
              <button type="button" class="btn btn-danger btn-sm ret-reject" data-id="${r.id}">Reject</button>
            </div>
          `
              : ''
          }
        </div>
      </div>
    `
    )
    .join('');

  el.querySelectorAll('.zoomable').forEach((img) => {
    img.addEventListener('click', () => openImageZoom(img.dataset.full, img.alt));
  });

  el.querySelectorAll('.ret-accept').forEach((btn) => {
    btn.addEventListener('click', () => {
      openConfirmPop('Accept this return?', 'Reverse pickup will be scheduled and the buyer refunded.', 'Accept return', async () => {
        try {
          const res = await apiRequest(`/seller/returns/${btn.dataset.id}/decision`, {
            method: 'POST',
            body: JSON.stringify({ decision: 'accept' })
          });
          showToast('✅ ' + res.message);
          loadSellerDashboard();
        } catch (err) {
          showToast('❌ ' + err.message);
        }
      });
    });
  });

  el.querySelectorAll('.ret-reject').forEach((btn) => {
    btn.addEventListener('click', () => openRejectReturnModal(Number(btn.dataset.id)));
  });
}

function setupRejectReturnModal() {
  const modal = document.getElementById('returnRejectModal');
  if (!modal) return;

  document.getElementById('closeRejectModal').onclick = () => {
    modal.classList.add('hidden');
    pendingReject = null;
  };
  modal.addEventListener('click', (e) => {
    if (e.target === modal) {
      modal.classList.add('hidden');
      pendingReject = null;
    }
  });

  document.getElementById('rejectReturnForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!pendingReject) return;
    const reason = document.getElementById('rejectReason').value.trim();
    if (reason.length < 5) return;
    try {
      const res = await apiRequest(`/seller/returns/${pendingReject}/decision`, {
        method: 'POST',
        body: JSON.stringify({ decision: 'reject_escalated', rejectionReason: reason })
      });
      showToast('⚠️ ' + res.message);
      modal.classList.add('hidden');
      pendingReject = null;
      e.target.reset();
      loadSellerDashboard();
    } catch (err) {
      showToast('❌ ' + err.message);
    }
  });
}

function openRejectReturnModal(returnId) {
  const modal = document.getElementById('returnRejectModal');
  if (!modal) return;
  pendingReject = returnId;

  // Show the product image first so the seller sees exactly what they reject.
  const r = sellerReturnsCache.find((x) => x.id === returnId);
  const preview = document.getElementById('rejectProductPreview');
  if (r && preview) {
    preview.innerHTML = `
      <img src="${escapeHTML(r.product_image || '/images/home-decor.svg')}" alt="${escapeHTML(r.product_name)}" onerror="this.onerror=null;this.src='/images/home-decor.svg';" />
      <div>
        <strong>${escapeHTML(r.product_name)}</strong>
        <div style="font-size:0.82rem; color:var(--muted);">${escapeHTML(r.order_code)} • Buyer: ${escapeHTML(r.buyer_name)}</div>
        <div style="font-size:0.84rem; margin-top:0.3rem;">"${escapeHTML(r.reason)}"</div>
      </div>
    `;
  }

  modal.classList.remove('hidden');
}

// ----------------------------------------------------------------------------
// Payouts — horizontal animated transit line
// ----------------------------------------------------------------------------
function renderWithdrawals(list) {
  const el = document.getElementById('withdrawalsList');
  if (list.length === 0) {
    el.innerHTML = '<p style="color:var(--muted);">No payout requests yet.</p>';
    return;
  }
  const stages = ['Requested', 'Cleared', 'Bank Transfer', 'Settled'];
  el.innerHTML = list
    .map((w) => {
      const current = Math.max(0, Math.min(stages.length - 1, w.transit_stage - 1));
      return `
      <div style="border:1px solid var(--border); border-radius:10px; padding:0.9rem; margin-bottom:0.85rem; background:var(--cream);">
        <div style="display:flex; justify-content:space-between; flex-wrap:wrap; gap:0.5rem; align-items:center;">
          <strong>${formatINR(w.net_payout)} Net</strong>
          ${statusChip(w.status, String(w.status).replace(/_/g, ' '))}
        </div>
        <small style="color:var(--muted);">Gross: ${formatINR(w.amount)} | 1% TDS: ${formatINR(w.tds_amount)} | Age: ${w.transaction_age_days} days</small>
        ${buildHStepsHTML(stages, current)}
        ${w.utr_reference ? `<small style="color:var(--dark-green); font-weight:700;">UTR: ${escapeHTML(w.utr_reference)}</small>` : ''}
      </div>
    `;
    })
    .join('');
  animateHSteps(el);
}

// ----------------------------------------------------------------------------
// Forms
// ----------------------------------------------------------------------------
function setupSellerForms() {
  const productForm = document.getElementById('sellerProductForm');
  const imageInput = document.getElementById('spImage');
  const imagePreview = document.getElementById('spImagePreview');

  // Live image preview as the seller picks a file
  imageInput.addEventListener('change', () => {
    const file = imageInput.files[0];
    if (file && imagePreview) {
      const reader = new FileReader();
      reader.onload = (ev) => {
        imagePreview.src = ev.target.result;
        imagePreview.classList.remove('hidden');
      };
      reader.readAsDataURL(file);
    } else if (imagePreview) {
      imagePreview.classList.add('hidden');
    }
  });

  // Live preview for KYC proof images + submit handler inside setupSellerForms():
const kycFilesInput = document.getElementById('kycProofFiles');
const kycPreviewBox = document.getElementById('kycProofPreview');
if (kycFilesInput && kycPreviewBox) {
  kycFilesInput.addEventListener('change', () => {
    kycPreviewBox.innerHTML = '';
    Array.from(kycFilesInput.files).forEach((file) => {
      const reader = new FileReader();
      reader.onload = (ev) => {
        const img = document.createElement('img');
        img.src = ev.target.result;
        img.style.cssText = 'width:76px; height:76px; object-fit:cover; border-radius:8px; border:1px solid var(--border);';
        kycPreviewBox.appendChild(img);
      };
      reader.readAsDataURL(file);
    });
  });
}

document.getElementById('kycSubmitForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const files = document.getElementById('kycProofFiles')?.files;
    if (!files || files.length === 0) {
      return showAlert('sellerAlert', 'Please attach at least one verification proof image.', 'error');
    }

    const fd = new FormData();
    Array.from(files).forEach((f) => fd.append('proofs', f));

    const upRes = await fetch(`${API_BASE_URL}/seller/upload-kyc-proofs`, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + getAuthToken() },
      body: fd
    });
    const upData = await upRes.json();
    if (!upRes.ok || !upData.success) {
      throw new Error(upData.message || 'Proof image upload failed.');
    }

    const res = await apiRequest('/seller/kyc', {
      method: 'POST',
      body: JSON.stringify({
        artisan_name: document.getElementById('kycArtisan').value.trim(),
        store_name: document.getElementById('kycStore').value.trim(),
        pehchan_id: document.getElementById('kycPehchan').value.trim(),
        gstin: document.getElementById('kycGstin').value.trim(),
        workshop_address: document.getElementById('kycAddress').value.trim(),
        doc_proofs: upData.proofUrls
      })
    });
    showToast('📋 ' + res.message);
    loadSellerDashboard();
  } catch (err) {
    showAlert('sellerAlert', err.message, 'error');
  }
});

  productForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      // 1. Upload the artwork image first (multipart), get a real public URL.
      let imageUrl = '/images/home-decor.svg';
      const imageFile = imageInput.files[0];
      if (imageFile) {
        const formData = new FormData();
        formData.append('image', await shrinkImage(imageFile));
        const uploadRes = await fetch(`${API_BASE_URL}/seller/upload-image`, {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + getAuthToken() },
          body: formData
        });
        const uploadData = await uploadRes.json();
        if (!uploadRes.ok || !uploadData.success) {
          throw new Error(uploadData.message || 'Image upload failed.');
        }
        imageUrl = uploadData.imageUrl;
      }

      // 2. Publish the product with the real image URL.
      const res = await apiRequest('/seller/products', {
        method: 'POST',
        body: JSON.stringify({
          name: document.getElementById('spName').value.trim(),
          mrp: Number(document.getElementById('spMrp').value),
          price: Number(document.getElementById('spPrice').value),
          stock: Number(document.getElementById('spStock').value),
          state: sellerStateCache?.registered_state || '',
          category: document.getElementById('spCategory').value,
          dispatch_hours: Number(document.getElementById('spHours').value),
          dispatch_minutes: Number(document.getElementById('spMinutes').value),
          image: imageUrl,
          description: document.getElementById('spDesc').value.trim(),
          heritage_story: document.getElementById('spStory').value.trim()
        })
      });
      showToast('✨ ' + res.message);
      e.target.reset();
      if (imagePreview) imagePreview.classList.add('hidden');
      loadSellerDashboard();
    } catch (err) {
      showAlert('sellerAlert', err.message, 'error');
    }
  });

  document.getElementById('withdrawalForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const res = await apiRequest('/seller/withdrawals', {
        method: 'POST',
        body: JSON.stringify({ amount: Number(document.getElementById('withdrawAmount').value) })
      });
      showToast('🏦 ' + res.message);
      e.target.reset();
      loadSellerDashboard();
    } catch (err) {
      showAlert('sellerAlert', err.message, 'error');
    }
  });

  document.getElementById('sellerTicketForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await apiRequest('/support/tickets', {
        method: 'POST',
        body: JSON.stringify({
          category: document.getElementById('stCategory').value,
          subject: document.getElementById('stSubject').value.trim(),
          message: document.getElementById('stMessage').value.trim(),
          priority: 'medium'
        })
      });
      showToast('💬 Message sent.');
      e.target.reset();
      loadSellerTickets();
    } catch (err) {
      showToast('❌ ' + err.message);
    }
  });
}

// ----------------------------------------------------------------------------
// Support: separate past conversations
// ----------------------------------------------------------------------------
async function loadSellerTickets() {
  const el = document.getElementById('sellerTicketsList');
  if (!el) return;
  try {
    const data = await apiRequest('/support/my-tickets');
    const list = data.tickets || [];
    if (list.length === 0) {
      el.innerHTML = '<p style="color:var(--muted);">No conversations yet. Start one on the right.</p>';
      return;
    }

    el.innerHTML = list
      .map((t) => {
        const msgs = t.messages || [];
        const last = msgs[msgs.length - 1];
        const preview = last ? `${last.sender_name}: ${last.message}` : 'No messages yet';
        return `
        <div class="thread" data-id="${t.id}">
          <div class="thread-head" role="button" tabindex="0">
            <span class="thread-avatar">${escapeHTML((t.ticket_number || 'HK').slice(0, 2))}</span>
            <div class="thread-main">
              <div class="thread-title">${escapeHTML(t.subject)}</div>
              <div class="thread-preview">${escapeHTML(preview)}</div>
            </div>
            <span class="thread-time">${new Date(t.updated_at || t.created_at).toLocaleDateString('en-IN')}</span>
            ${statusChip(t.status)}
            <span class="thread-chev">▾</span>
          </div>
          <div class="thread-body">
            <div style="font-size:0.78rem; color:var(--muted); margin-bottom:0.6rem;">
              Ticket <strong>${escapeHTML(t.ticket_number)}</strong> • ${msgs.length} message${msgs.length === 1 ? '' : 's'}
            </div>
            <div class="chat-box">
              ${msgs
                .map(
                  (m) => `<div class="chat-msg ${escapeHTML(m.sender_role)}"><small><b>${escapeHTML(m.sender_name)}</b></small><br/>${escapeHTML(m.message)}</div>`
                )
                .join('')}
            </div>
            <form class="st-reply-form" data-id="${t.id}" style="display:flex; gap:0.4rem; margin-top:0.7rem;">
              <input class="form-control" placeholder="Reply to support..." required />
              <button class="btn btn-secondary btn-sm" type="submit">Send</button>
            </form>
          </div>
        </div>
      `;
      })
      .join('');

    el.querySelectorAll('.thread-head').forEach((head) => {
      const toggle = () => head.parentElement.classList.toggle('open');
      head.addEventListener('click', toggle);
      head.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          toggle();
        }
      });
    });

    el.querySelectorAll('.st-reply-form').forEach((f) => {
      f.addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          await apiRequest(`/support/tickets/${f.dataset.id}/reply`, {
            method: 'POST',
            body: JSON.stringify({ message: f.querySelector('input').value.trim() })
          });
          loadSellerTickets();
        } catch (err) {
          showToast('❌ ' + err.message);
        }
      });
    });
  } catch {}
}

// Values match the home page category tabs
const PRODUCT_CATEGORIES = [['Textiles', 'Textiles'], ['Paintings', 'Paintings & Art'], ['Pottery', 'Pottery'],
  ['Jewellery', 'Jewellery'], ['Home Decor', 'Home Decor'], ['Utensils', 'Utensils'], ['Antique-Style Collectibles', 'Antique-Style Collectibles'], ['Metal Craft', 'Metal Craft'], ['Wood Craft', 'Wood Craft'], ['Stone Craft', 'Stone Craft'], ['Bamboo & Cane', 'Bamboo & Cane'], ['Leather Craft', 'Leather Craft'], ['Musical Instruments', 'Musical Instruments']];

function categoryOptions(current) {
  const known = PRODUCT_CATEGORIES.some(([value]) => value === current);
  const first = known ? '' : '<option value="" selected>Choose category</option>';
  return first + PRODUCT_CATEGORIES.map(([value, label]) =>
    `<option value="${value}" ${value === current ? 'selected' : ''}>${label}</option>`).join('');
}

async function uploadProductPhoto(file) {
  const formData = new FormData();
  formData.append('image', await shrinkImage(file));
  const res = await fetch(`${API_BASE_URL}/seller/upload-image`, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + getAuthToken() },
    body: formData
  });
  const data = await res.json();
  if (!res.ok || !data.success) throw new Error(data.message || 'Image upload failed.');
  return data.imageUrl;
}
