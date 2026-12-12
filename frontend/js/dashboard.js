// ============================================================================
// Buyer Dashboard Script (frontend/js/dashboard.js)
// Strictly Buyer Only. Powers Orders with animated status lines, Invoices &
// Authenticity Certificates, Return Requests, Ledger, past Support conversations and
// Profile settings.
// ============================================================================

let buyerOrdersCache = [];
let pendingReturnOrderId = null;

document.addEventListener('DOMContentLoaded', () => {
  const user = requirePageRole('buyer');
  if (!user) return;

  setupTabs();
  loadMyOrders();
  loadLedger();
  loadBuyerTickets();
  loadProfile();
  setupTicketCreation();
  setupProfileAndOtp();
  setupReturnModal();
});

function setupTabs() {
  document.querySelectorAll('.portal-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.portal-tab').forEach((t) => t.classList.remove('active'));
      document.querySelectorAll('.tab-panel').forEach((p) => p.classList.add('hidden'));
      tab.classList.add('active');
      document.getElementById(tab.dataset.tab).classList.remove('hidden');
    });
  });
}

const ORDER_STEPS = ['Ordered', 'Processed', 'Dispatched', 'Delivered'];

function orderStepIndex(order) {
  if (order.order_status === 'Cancelled') return -1;
  return Math.max(0, ORDER_STEPS.indexOf(order.order_status));
}

/** Cancel is allowed only before the seller starts processing. */
function canCancelOrder(order) {
  return order.order_status === 'Ordered' && order.seller_fulfillment_status === 'new';
}

function canRequestReturn(order) {
  return order.order_status !== 'Cancelled' && order.order_status !== 'Ordered';
}

async function loadMyOrders() {
  const container = document.getElementById('ordersListContainer');
  try {
    const data = await apiRequest('/orders/my-orders');
    buyerOrdersCache = data.orders || [];

    // Populate order dropdown inside the Support form
    const orderSelect = document.getElementById('ticketOrderId');
    if (orderSelect) {
      orderSelect.innerHTML =
        '<option value="">General (No specific order)</option>' +
        buyerOrdersCache
          .map((o) => `<option value="${o.id}">${escapeHTML(o.order_code)} (${formatINR(o.total_amount)})</option>`)
          .join('');
    }

    if (buyerOrdersCache.length === 0) {
      container.innerHTML = `
        <div class="card-panel" style="text-align:center; padding:2.4rem;">
          <h3>No orders placed yet</h3>
          <p style="color:var(--muted); margin:0.5rem 0 1rem;">Discover verified handicrafts from across India.</p>
          <a href="products.html" class="btn btn-primary">Explore Crafts</a>
        </div>
      `;
      return;
    }

    container.innerHTML = buyerOrdersCache.map(renderOrderCard).join('');

    bindOrderCardActions(container);
    animateHSteps(container);
  } catch (err) {
    container.innerHTML = `<div class="alert alert-error">${escapeHTML(err.message)}</div>`;
  }
}

function renderOrderCard(order) {
  const items = order.items || [];
  const firstImage = items[0]?.product_image || '/images/home-decor.svg';
  const isCancelled = order.order_status === 'Cancelled';
  const isDelivered = order.order_status === 'Delivered';

  const statusLine = isCancelled
    ? `<div class="alert alert-error" style="margin:0.8rem 0 0;">❌ Order Cancelled — refund initiated to your original payment method.</div>`
    : buildHStepsHTML(ORDER_STEPS, orderStepIndex(order));

  const itemsHtml = items
    .map(
      (i) => `
      <div style="display:flex; justify-content:space-between; align-items:center; padding:0.3rem 0; font-size:0.9rem;">
        <span>${escapeHTML(i.product_name)} × ${i.quantity} (${escapeHTML(i.product_state || 'India')})</span>
        <strong>${formatINR(i.price * i.quantity)}</strong>
      </div>
    `
    )
    .join('');

  const returnsHtml = (order.returns || [])
    .map(
      (r) => `
      <div class="alert alert-info" style="margin-top:0.6rem; margin-bottom:0; font-size:0.83rem;">
        🔄 Return #${r.id}: <strong>${escapeHTML(r.status)}</strong> — "${escapeHTML(r.reason)}"
        ${r.rejection_reason ? `<br />Seller Note: ${escapeHTML(r.rejection_reason)}` : ''}
      </div>
    `
    )
    .join('');

  const cancelBtn = canCancelOrder(order)
    ? `<button type="button" class="btn btn-outline btn-sm cancel-btn" data-id="${order.id}" data-code="${escapeHTML(order.order_code)}">✕ Cancel Order</button>`
    : '';

  const returnBtn = canRequestReturn(order)
    ? `<button type="button" class="btn btn-outline btn-sm return-btn" data-id="${order.id}">↩️ Request Return</button>`
    : '';

  return `
    <div class="order-card card-panel">
      <div class="order-head">
        <img class="order-thumb" src="${escapeHTML(firstImage)}" alt="${escapeHTML(items[0]?.product_name || 'Order')}" />
        <div class="order-meta">
          <strong class="order-code">${escapeHTML(order.order_code)}</strong>
          <span class="order-sub">Tracking: ${escapeHTML(order.tracking_number || '—')}</span>
        </div>
      </div>

      ${statusLine}

      <div style="border-top:1px dashed var(--border); border-bottom:1px dashed var(--border); padding:0.6rem 0; margin:0.2rem 0 0.6rem;">
        ${itemsHtml}
      </div>

      <div style="display:flex; justify-content:space-between; flex-wrap:wrap; gap:0.5rem; font-size:0.9rem;">
        <span>Payment: <strong>${escapeHTML(order.payment_method)}</strong> (${escapeHTML(order.payment_id)})</span>
        <strong style="font-size:1.05rem; color:var(--maroon);">Total: ${formatINR(order.total_amount)}</strong>
      </div>
      <p style="font-size:0.82rem; color:var(--muted); margin-top:0.3rem;">Ship to: ${escapeHTML(order.shipping_address)}</p>

      ${returnsHtml}

      <div style="display:flex; gap:0.6rem; flex-wrap:wrap; margin-top:0.9rem;">
        <button type="button" class="btn btn-green btn-sm invoice-btn" data-id="${order.id}" ${!isDelivered ? 'disabled title="Unlocks after Delivered"' : ''}>
          ${isDelivered ? '📜 Invoice & Certificate' : '🔒 Invoice Unlocks on Delivery'}
        </button>
        ${returnBtn}
        ${cancelBtn}
        <button type="button" class="btn btn-outline btn-sm dispute-btn" data-id="${order.id}" data-code="${escapeHTML(order.order_code)}">
          💬 Get Help
        </button>
      </div>
    </div>
  `;
}

function bindOrderCardActions(container) {
  container.querySelectorAll('.invoice-btn').forEach((btn) => {
    btn.addEventListener('click', () => openInvoiceModal(Number(btn.dataset.id)));
  });

  container.querySelectorAll('.return-btn').forEach((btn) => {
    btn.addEventListener('click', () => openReturnModal(Number(btn.dataset.id)));
  });

  container.querySelectorAll('.cancel-btn').forEach((btn) => {
    btn.addEventListener('click', () => confirmCancelOrder(Number(btn.dataset.id), btn.dataset.code));
  });

  container.querySelectorAll('.dispute-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelector('[data-tab="supportTab"]').click();
      const sel = document.getElementById('ticketOrderId');
      if (sel) sel.value = btn.dataset.id;
      document.getElementById('ticketSubject').value = `Issue regarding Order ${btn.dataset.code}`;
    });
  });
}

// ----------------------------------------------------------------------------
// Cancel Order (only before the seller has started processing)
// ----------------------------------------------------------------------------
function confirmCancelOrder(orderId, orderCode) {
  openConfirmPop(
    `Cancel Order ${orderCode}?`,
    'The seller has not started processing yet, so a full refund will be issued to your original payment method.',
    'Yes, cancel it',
    async () => {
      try {
        const res = await apiRequest(`/orders/${orderId}/cancel`, { method: 'POST' });
        showToast('✅ ' + res.message);
        loadMyOrders();
      } catch (err) {
        showToast('❌ ' + err.message);
      }
    }
  );
}

// ----------------------------------------------------------------------------
// Return Request (modal, not prompt())
// ----------------------------------------------------------------------------
function setupReturnModal() {
  const modal = document.getElementById('returnModal');
  if (!modal) return;

  document.getElementById('closeReturnModal').onclick = () => {
    modal.classList.add('hidden');
    pendingReturnOrderId = null;
  };

  modal.addEventListener('click', (e) => {
    if (e.target === modal) {
      modal.classList.add('hidden');
      pendingReturnOrderId = null;
    }
  });

  document.getElementById('returnForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!pendingReturnOrderId) return;
    const reason = document.getElementById('returnReason').value;
    const notes = document.getElementById('returnNotes').value.trim();
    try {
      const res = await apiRequest(`/orders/${pendingReturnOrderId}/return`, {
        method: 'POST',
        body: JSON.stringify({ reason: notes ? `${reason} — ${notes}` : reason })
      });
      showToast('✅ ' + res.message);
      modal.classList.add('hidden');
      pendingReturnOrderId = null;
      e.target.reset();
      loadMyOrders();
    } catch (err) {
      showToast('❌ ' + err.message);
    }
  });
}

function openReturnModal(orderId) {
  const modal = document.getElementById('returnModal');
  if (!modal) return;
  pendingReturnOrderId = orderId;

  const order = buyerOrdersCache.find((o) => o.id === orderId);
  const line = document.getElementById('returnProductLine');
  if (line && order) {
    const names = (order.items || []).map((i) => i.product_name).join(', ');
    line.textContent = `${order.order_code} — ${names}`;
  }
  modal.classList.remove('hidden');
}

// ----------------------------------------------------------------------------
// Invoice & Certificate
// ----------------------------------------------------------------------------
async function openInvoiceModal(orderId) {
  try {
    const data = await apiRequest(`/orders/${orderId}/invoice`);
    const inv = data.invoice;
    const modal = document.getElementById('invoiceModal');
    document.getElementById('closeInvoiceModal').onclick = () => modal.classList.add('hidden');

    document.getElementById('invoiceModalBody').innerHTML = `
      <div style="border:1px solid var(--border); padding:1.1rem; border-radius:10px; background:var(--cream); margin-bottom:1rem;">
        <div style="display:flex; justify-content:space-between; flex-wrap:wrap; gap:0.5rem;">
          <div>
            <strong>Invoice No:</strong> ${escapeHTML(inv.invoiceNumber)}<br />
            <strong>Order Code:</strong> ${escapeHTML(inv.order.order_code)}
          </div>
          <div style="text-align:right;">
            <strong>Payment ID:</strong> ${escapeHTML(inv.order.payment_id)}<br />
            <strong>Delivered:</strong> ${new Date(inv.order.delivered_at).toLocaleDateString('en-IN')}
          </div>
        </div>
        <hr style="margin:0.8rem 0; border-color:var(--border);" />
        ${inv.items
          .map(
            (i) => `
          <div style="margin-bottom:0.65rem;">
            <strong>${escapeHTML(i.product_name)}</strong> × ${i.quantity} — ${formatINR(i.price * i.quantity)}<br />
            <small style="color:var(--dark-green);">
              ✓ Authenticity Code: <strong>${escapeHTML(i.gi_certificate_code)}</strong> |
              Seller: ${escapeHTML(i.store_name)} (GSTIN: ${escapeHTML(i.gstin || 'Registered')})
            </small>
          </div>
        `
          )
          .join('')}
        <hr style="margin:0.8rem 0; border-color:var(--border);" />
        <strong>Total Paid (incl. GST &amp; Shipping): ${formatINR(inv.order.total_amount)}</strong>
      </div>
    `;
    modal.classList.remove('hidden');
  } catch (err) {
    showToast('❌ ' + err.message);
  }
}

// ----------------------------------------------------------------------------
// Payment Ledger
// ----------------------------------------------------------------------------
async function loadLedger() {
  const tbody = document.getElementById('ledgerTableBody');
  if (!tbody) return;
  try {
    const res = await apiRequest('/orders/ledger');
    tbody.innerHTML = (res.ledger || [])
      .map(
        (r) => `
        <tr>
          <td><strong>${escapeHTML(r.order_code)}</strong></td>
          <td>${escapeHTML(r.payment_id)}</td>
          <td>${escapeHTML(r.payment_method)}</td>
          <td>${formatINR(r.subtotal)}</td>
          <td>-${formatINR(Number(r.discount_amount) + Number(r.gift_card_used))}</td>
          <td><strong>${formatINR(r.total_amount)}</strong></td>
          <td>${statusChip(r.escrow_status)}</td>
          <td>${new Date(r.created_at).toLocaleDateString('en-IN')}</td>
        </tr>
      `
      )
      .join('');
  } catch {}
}

// ----------------------------------------------------------------------------
// Support: each past conversation is its own collapsed thread
// ----------------------------------------------------------------------------
async function loadBuyerTickets() {
  const listEl = document.getElementById('buyerTicketsList');
  if (!listEl) return;
  try {
    const data = await apiRequest('/support/my-tickets');
    const tickets = data.tickets || [];
    if (tickets.length === 0) {
      listEl.innerHTML = '<p style="color:var(--muted);">No conversations yet. Start one on the right.</p>';
      return;
    }

    listEl.innerHTML = tickets.map(renderTicketThread).join('');
    bindTicketThreads(listEl);
  } catch {}
}

function renderTicketThread(t) {
  const msgs = t.messages || [];
  const last = msgs[msgs.length - 1];
  const preview = last ? `${last.sender_name}: ${last.message}` : 'No messages yet';
  const when = t.updated_at || t.created_at;

  return `
    <div class="thread" data-id="${t.id}">
      <div class="thread-head" role="button" tabindex="0">
        <span class="thread-avatar">${escapeHTML((t.ticket_number || 'HK').slice(0, 2))}</span>
        <div class="thread-main">
          <div class="thread-title">${escapeHTML(t.subject)}</div>
          <div class="thread-preview">${escapeHTML(preview)}</div>
        </div>
        <span class="thread-time">${new Date(when).toLocaleDateString('en-IN')}</span>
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
              (m) => `
            <div class="chat-msg ${escapeHTML(m.sender_role)}">
              <small style="font-weight:700; display:block;">${escapeHTML(m.sender_name)}</small>
              ${escapeHTML(m.message)}
            </div>
          `
            )
            .join('')}
        </div>
        <form class="ticket-reply-form" data-id="${t.id}" style="display:flex; gap:0.45rem; margin-top:0.7rem;">
          <input type="text" class="form-control" placeholder="Reply to Support Agent..." required />
          <button type="submit" class="btn btn-secondary btn-sm">Send</button>
        </form>
      </div>
    </div>
  `;
}

function bindTicketThreads(listEl) {
  listEl.querySelectorAll('.thread-head').forEach((head) => {
    const toggle = () => head.parentElement.classList.toggle('open');
    head.addEventListener('click', (e) => {
      if (e.target.closest('form')) return;
      toggle();
    });
    head.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        toggle();
      }
    });
  });

  listEl.querySelectorAll('.ticket-reply-form').forEach((form) => {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const input = form.querySelector('input');
      try {
        await apiRequest(`/support/tickets/${form.dataset.id}/reply`, {
          method: 'POST',
          body: JSON.stringify({ message: input.value.trim() })
        });
        loadBuyerTickets();
      } catch (err) {
        showToast('❌ ' + err.message);
      }
    });
  });
}

function setupTicketCreation() {
  document.getElementById('buyerNewTicketForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const res = await apiRequest('/support/tickets', {
        method: 'POST',
        body: JSON.stringify({
          category: document.getElementById('ticketCategory').value,
          orderId: document.getElementById('ticketOrderId').value || null,
          subject: document.getElementById('ticketSubject').value.trim(),
          message: document.getElementById('ticketMessage').value.trim(),
          priority: 'medium'
        })
      });
      showToast('💬 ' + res.message);
      e.target.reset();
      loadBuyerTickets();
    } catch (err) {
      showAlert('dashboardAlert', err.message, 'error');
    }
  });
}

// ----------------------------------------------------------------------------
// Profile
// ----------------------------------------------------------------------------
async function loadProfile() {
  try {
    const data = await apiRequest('/users/profile');
    const u = data.user;
    document.getElementById('profName').value = u.name || '';
    document.getElementById('profAge').value = u.age || '';
    document.getElementById('profEmail').value = u.email || '';
    document.getElementById('profAddress').value = u.address || '';
    document.getElementById('profAvatar').value = u.avatar_key || 'lotus';
    document.getElementById('profTheme').value = u.theme_pref || 'warm';
    document.getElementById('profLang').value = u.language_pref || 'en';
    document.getElementById('currentPhoneText').textContent = u.phone;

    if (u.is_profile_locked) {
      document.getElementById('profName').disabled = true;
      document.getElementById('profAge').disabled = true;
      document.getElementById('identityLockNote').innerHTML =
        '🔒 <strong>Locked:</strong> your name and age are saved and read-only.';
    } else {
      document.getElementById('identityLockNote').textContent =
        '💡 Save your name and age once to lock them in.';
    }

    const picker = document.getElementById('avatarPicker');
    picker.innerHTML = (data.allowedAvatars || ['lotus', 'peacock', 'diya'])
      .map(
        (key) => `
        <button type="button" class="btn btn-sm ${key === u.avatar_key ? 'btn-primary' : 'btn-outline'} avatar-opt" data-key="${key}">
          ${AVATAR_ICONS[key] || '🪷'} ${key}
        </button>
      `
      )
      .join('');

    picker.querySelectorAll('.avatar-opt').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.getElementById('profAvatar').value = btn.dataset.key;
        picker.querySelectorAll('.avatar-opt').forEach((b) => {
          b.className = `btn btn-sm ${b === btn ? 'btn-primary' : 'btn-outline'} avatar-opt`;
        });
      });
    });
  } catch (err) {
    showAlert('dashboardAlert', err.message, 'error');
  }
}

function setupProfileAndOtp() {
  document.getElementById('profileForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const res = await apiRequest('/users/profile', {
        method: 'PUT',
        body: JSON.stringify({
          name: document.getElementById('profName').value.trim(),
          age: document.getElementById('profAge').value,
          address: document.getElementById('profAddress').value.trim(),
          avatar_key: document.getElementById('profAvatar').value,
          theme_pref: document.getElementById('profTheme').value,
          language_pref: document.getElementById('profLang').value
        })
      });
      localStorage.setItem(USER_KEY, JSON.stringify(res.user));
      applyThemePreference(res.user.theme_pref);
      showToast('✅ ' + res.message);
      loadProfile();
    } catch (err) {
      showAlert('dashboardAlert', err.message, 'error');
    }
  });

  document.getElementById('sendOtpBtn').addEventListener('click', async () => {
    const newPhone = document.getElementById('newPhoneInput').value.trim();
    try {
      const res = await apiRequest('/users/phone/request-otp', {
        method: 'POST',
        body: JSON.stringify({ newPhone })
      });
      document.getElementById('otpChallengeBox').classList.remove('hidden');
      document.getElementById('otpInfoMsg').textContent = res.message;
    } catch (err) {
      showToast('❌ ' + err.message);
    }
  });

  document.getElementById('verifyOtpBtn').addEventListener('click', async () => {
    const otp = document.getElementById('otpCodeInput').value.trim();
    try {
      const res = await apiRequest('/users/phone/verify-otp', {
        method: 'POST',
        body: JSON.stringify({ otp })
      });
      showToast('✅ ' + res.message);
      document.getElementById('otpChallengeBox').classList.add('hidden');
      document.getElementById('newPhoneInput').value = '';
      document.getElementById('otpCodeInput').value = '';
      loadProfile();
    } catch (err) {
      showToast('❌ ' + err.message);
    }
  });
}
