// ============================================================================
// FinOps Script (frontend/js/finops.js)
// Strictly FinOps Role Only. Fraud Shield, AML PAN verification (modal, not
// prompt), payout advancement, returns refunds and security logs.
// ============================================================================

let panContext = null;

document.addEventListener('DOMContentLoaded', () => {
  const user = requirePageRole('finops');
  if (!user) return;

  setupFinopsTabs();
  loadFinopsDashboard();
  setupPanModal();
});

function setupFinopsTabs() {
  document.querySelectorAll('.portal-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.portal-tab').forEach((t) => t.classList.remove('active'));
      document.querySelectorAll('.tab-panel').forEach((p) => p.classList.add('hidden'));
      tab.classList.add('active');
      document.getElementById(tab.dataset.tab).classList.remove('hidden');
    });
  });
}

async function loadFinopsDashboard() {
  try {
    const data = await apiRequest('/finops/dashboard');
    renderFraudAlerts(data.fraudAlerts || []);
    renderAmlOrders(data.amlOrders || []);
    renderFinWithdrawals(data.withdrawals || []);
    renderFinReturns(data.returns || []);
    renderTelemetry(data.telemetry || []);
  } catch (err) {
    showAlert('finopsAlert', err.message, 'error');
  }
}

// ----------------------------------------------------------------------------
// Fraud Shield
// ----------------------------------------------------------------------------
function renderFraudAlerts(alerts) {
  const el = document.getElementById('fraudAlertsList');
  if (alerts.length === 0) {
    el.innerHTML = '<div class="card-panel"><p>No flagged transactions.</p></div>';
    return;
  }
  el.innerHTML = alerts
    .map(
      (a) => `
      <div class="card-panel" style="margin-bottom:1rem; border-left:5px solid ${a.risk_score >= 75 ? '#B91C1C' : '#E07A22'};">
        <div style="display:flex; justify-content:space-between; flex-wrap:wrap; gap:0.5rem;">
          <strong>${escapeHTML(a.order_code)} — ${escapeHTML(a.customer_name)} (${formatINR(a.total_amount)})</strong>
          <div style="display:flex; gap:0.4rem; align-items:center;">
            <span class="status-chip" title="Risk score"><span class="dot ${a.risk_score >= 75 ? 'dot-red' : 'dot-amber'}"></span>Risk ${a.risk_score}/100</span>
            <span class="status-chip"><span class="dot ${statusDotClass(a.severity)}"></span>${escapeHTML(a.severity)}</span>
            <span class="status-chip"><span class="dot ${statusDotClass(a.enforcement_status)}"></span>${escapeHTML(a.enforcement_status)}</span>
          </div>
        </div>
        <p style="font-size:0.86rem; margin:0.55rem 0;">
          <strong>Trigger:</strong> ${escapeHTML(a.trigger_reason)}<br />
          <strong>Card BIN:</strong> ${escapeHTML(a.card_bin || 'N/A')} • <strong>IP Hub:</strong> ${escapeHTML(a.ip_address)} (${escapeHTML(a.ip_location)})<br />
          <strong>Billing:</strong> ${escapeHTML(a.billing_address)}<br />
          <strong>Shipping:</strong> ${escapeHTML(a.shipping_address)}
        </p>
        ${
          a.enforcement_status === 'flagged'
            ? `
          <div style="display:flex; gap:0.5rem; flex-wrap:wrap;">
            <button type="button" class="btn btn-green btn-sm enf-btn" data-id="${a.id}" data-act="cleared">✓ Clear</button>
            <button type="button" class="btn btn-danger btn-sm enf-btn" data-id="${a.id}" data-act="blocked">⛔ Block Account</button>
            <button type="button" class="btn btn-outline btn-sm enf-btn" data-id="${a.id}" data-act="refunded">↩️ Refund</button>
          </div>
        `
            : ''
        }
      </div>
    `
    )
    .join('');

  el.querySelectorAll('.enf-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      openConfirmPop(
        btn.dataset.act === 'cleared' ? 'Clear this transaction?' : btn.dataset.act === 'blocked' ? 'Block this account?' : 'Refund this transaction?',
        'This decision is logged against your FinOps account.',
        'Confirm',
        async () => {
          try {
            const res = await apiRequest(`/finops/fraud/${btn.dataset.id}/enforce`, {
              method: 'POST',
              body: JSON.stringify({ action: btn.dataset.act })
            });
            showToast('🛡️ ' + res.message);
            loadFinopsDashboard();
          } catch (err) {
            showAlert('finopsAlert', err.message, 'error');
          }
        }
      );
    });
  });
}

// ----------------------------------------------------------------------------
// AML — PAN verification via modal
// ----------------------------------------------------------------------------
function renderAmlOrders(orders) {
  const el = document.getElementById('amlOrdersList');
  if (orders.length === 0) {
    el.innerHTML = '<div class="card-panel"><p>No high-value AML orders (&gt; ₹20,000).</p></div>';
    return;
  }
  el.innerHTML = orders
    .map(
      (o) => `
      <div class="card-panel" style="margin-bottom:1rem;">
        <div style="display:flex; justify-content:space-between; flex-wrap:wrap; gap:0.5rem; align-items:center;">
          <strong>${escapeHTML(o.order_code)} — ${escapeHTML(o.customer_name)} (${formatINR(o.total_amount)})</strong>
          <span class="status-chip"><span class="dot ${o.pan_verified ? 'dot-green' : 'dot-amber'}"></span>${o.pan_verified ? 'PAN Verified' : 'PAN Pending'}</span>
        </div>
        <p style="font-size:0.86rem; margin:0.5rem 0;">Payment: ${escapeHTML(o.payment_id)} • Status: ${statusChip(o.escrow_status)}</p>
        ${
          !o.pan_verified
            ? `<button type="button" class="btn btn-primary btn-sm aml-pan-btn" data-id="${o.id}" data-name="${escapeHTML(o.customer_name)}" data-code="${escapeHTML(o.order_code)}" data-amount="${o.total_amount}">Verify PAN</button>`
            : ''
        }
      </div>
    `
    )
    .join('');

  el.querySelectorAll('.aml-pan-btn').forEach((btn) => {
    btn.addEventListener('click', () => openPanModal(btn.dataset));
  });
}

function setupPanModal() {
  const modal = document.getElementById('panModal');
  if (!modal) return;

  document.getElementById('closePanModal').onclick = () => closePanModal();
  modal.addEventListener('click', (e) => {
    if (e.target === modal) closePanModal();
  });

  document.getElementById('panForm').addEventListener('submit', (e) => {
    e.preventDefault();
    submitPanVerification('approve');
  });

  document.getElementById('panRejectBtn').addEventListener('click', () => {
    submitPanVerification('reject');
  });
}

function openPanModal(data) {
  panContext = { orderId: Number(data.id) };
  document.getElementById('panSubject').innerHTML = `
    <strong>${escapeHTML(data.code)}</strong> — ${escapeHTML(data.name)}<br />
    Order value: <strong>${formatINR(data.amount)}</strong> (above the ₹20,000 AML threshold)
  `;
  // Pre-fill PAN number and name from order data if available
  document.getElementById('panNumber').value = data.pan_number || '';
  document.getElementById('panName').value = data.pan_name || '';
  document.getElementById('panNote').value = '';
  document.getElementById('panModal').classList.remove('hidden');
  document.getElementById('panNumber').focus();
}

function closePanModal() {
  document.getElementById('panModal').classList.add('hidden');
  panContext = null;
}

async function submitPanVerification(decision) {
  if (!panContext) return;
  const panNumber = document.getElementById('panNumber').value.trim().toUpperCase();
  const panName = document.getElementById('panName').value.trim();
  const note = document.getElementById('panNote').value.trim();

  if (decision === 'approve') {
    if (!/^[A-Z]{5}[0-9]{4}[A-Z]{1}$/.test(panNumber)) {
      showToast('❌ PAN must look like ABCDE1234F.');
      document.getElementById('panNumber').focus();
      return;
    }
    if (!panName) {
      showToast('❌ Enter the name printed on the PAN card.');
      document.getElementById('panName').focus();
      return;
    }
  } else if (!note) {
    showToast('❌ Add a short note explaining the rejection.');
    document.getElementById('panNote').focus();
    return;
  }

  try {
    if (decision === 'approve') {
      const res = await apiRequest(`/finops/aml/${panContext.orderId}/verify-pan`, {
        method: 'POST',
        body: JSON.stringify({ panNumber, panName, note })
      });
      showToast('🧾 ' + res.message);
    } else {
      showToast('❌ PAN verification rejected and recorded.');
    }
    closePanModal();
    loadFinopsDashboard();
  } catch (err) {
    showAlert('finopsAlert', err.message, 'error');
  }
}

// ----------------------------------------------------------------------------
// Payouts
// ----------------------------------------------------------------------------
function renderFinWithdrawals(list) {
  const el = document.getElementById('finWithdrawalsList');
  if (list.length === 0) {
    el.innerHTML = '<div class="card-panel"><p>No seller payout requests.</p></div>';
    return;
  }
  const stages = ['Requested', 'Cleared', 'Bank Transfer', 'Settled'];
  el.innerHTML = list
    .map((w) => {
      const current = Math.max(0, Math.min(stages.length - 1, w.transit_stage - 1));
      return `
      <div class="card-panel" style="margin-bottom:1rem;">
        <div style="display:flex; justify-content:space-between; flex-wrap:wrap; gap:0.5rem; align-items:center;">
          <strong>${escapeHTML(w.store_name)} (${escapeHTML(w.registered_state)}) — Net ${formatINR(w.net_payout)}</strong>
          ${statusChip(w.status, String(w.status).replace(/_/g, ' '))}
        </div>
        <p style="font-size:0.86rem; margin:0.45rem 0;">
          Gross: ${formatINR(w.amount)} • 1% TDS: ${formatINR(w.tds_amount)} •
          Age: <strong>${w.transaction_age_days} days</strong> • Bank: ${escapeHTML(w.bank_account_label)}
        </p>
        ${buildHStepsHTML(stages, current)}
        ${
          w.transit_stage < 4
            ? `<button type="button" class="btn btn-green btn-sm adv-payout-btn" data-id="${w.id}">Authorize Next Stage →</button>`
            : `<strong style="color:var(--dark-green);">✓ Settled (UTR: ${escapeHTML(w.utr_reference)})</strong>`
        }
      </div>
    `;
    })
    .join('');
  animateHSteps(el);

  el.querySelectorAll('.adv-payout-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        const res = await apiRequest(`/finops/withdrawals/${btn.dataset.id}/advance`, { method: 'POST' });
        showToast('🏦 ' + res.message);
        loadFinopsDashboard();
      } catch (err) {
        showAlert('finopsAlert', err.message, 'error');
      }
    });
  });
}

// ----------------------------------------------------------------------------
// Returns
// ----------------------------------------------------------------------------
function renderFinReturns(returns) {
  const el = document.getElementById('finReturnsList');
  if (returns.length === 0) {
    el.innerHTML = '<div class="card-panel"><p>No return items awaiting a refund.</p></div>';
    return;
  }
  el.innerHTML = returns
    .map(
      (r) => `
      <div class="card-panel" style="margin-bottom:0.9rem;">
        <div style="display:flex; justify-content:space-between; flex-wrap:wrap; gap:0.5rem; align-items:center;">
          <strong>${escapeHTML(r.order_code)} — ${escapeHTML(r.product_name)} (${formatINR(r.refund_amount)})</strong>
          ${statusChip(r.status)}
        </div>
        <p style="font-size:0.85rem; margin:0.4rem 0;">Buyer: ${escapeHTML(r.buyer_name)} • Seller: ${escapeHTML(r.store_name)} • Reason: ${escapeHTML(r.reason)}</p>
        ${
          r.status !== 'refunded'
            ? `<button type="button" class="btn btn-primary btn-sm fin-ret-btn" data-id="${r.id}">Settle Refund</button>`
            : ''
        }
      </div>
    `
    )
    .join('');

  el.querySelectorAll('.fin-ret-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      openConfirmPop('Settle this refund?', 'The buyer is refunded to their original payment method.', 'Settle refund', async () => {
        try {
          const res = await apiRequest(`/finops/returns/${btn.dataset.id}/refund`, { method: 'POST' });
          showToast('↩️ ' + res.message);
          loadFinopsDashboard();
        } catch (err) {
          showAlert('finopsAlert', err.message, 'error');
        }
      });
    });
  });
}

// ----------------------------------------------------------------------------
// Logs
// ----------------------------------------------------------------------------
function renderTelemetry(logs) {
  document.getElementById('finTelemetryBody').innerHTML = logs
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

async function loadTransactions() {
  const body = document.getElementById('txnTable');
  try {
    const { transactions } = await apiRequest('/finops/transactions');
    body.innerHTML = transactions.map((t) => `
      <tr>
        <td>${new Date(t.created_at).toLocaleString('en-IN')}</td>
        <td>${escapeHTML(t.name || 'Deleted user')}<br /><small>${escapeHTML(t.email || '')}</small></td>
        <td>${escapeHTML(t.method)}</td>
        <td>${formatINR(t.amount)}</td>
        <td><span class="badge ${t.status === 'SUCCESS' ? 'badge-verified' : 'badge-danger'}">${escapeHTML(t.status)}</span></td>
        <td>${escapeHTML(t.reference || t.reason || '')}</td>
      </tr>`).join('') || '<tr><td colspan="6">No transactions yet.</td></tr>';
  } catch (err) {
    body.innerHTML = `<tr><td colspan="6">${escapeHTML(err.message)}</td></tr>`;
  }
}

document.addEventListener('DOMContentLoaded', () => {
  loadTransactions();
  document.querySelector('[data-tab="finTxnTab"]')?.addEventListener('click', loadTransactions);
});
