// ============================================================================
// Customer Support Specialist Script (frontend/js/support.js)
// Strictly Support Role Only. Manages buyer/seller tickets as separate past
// threads, coloured status/priority dots, reply macros and refunds.
// ============================================================================

let refundContext = null;

document.addEventListener('DOMContentLoaded', () => {
  const user = requirePageRole('support');
  if (!user) return;

  loadSupportQueue();
  document.getElementById('supFilterBtn').addEventListener('click', loadSupportQueue);

  ['supSearch', 'supRole', 'supStatus', 'supPriority'].forEach((id) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener(id === 'supSearch' ? 'input' : 'change', loadSupportQueue);
  });

  setupRefundModal();
});

async function loadSupportQueue() {
  const search = document.getElementById('supSearch').value.trim().toLowerCase();
  const role = document.getElementById('supRole').value;
  const status = document.getElementById('supStatus').value;
  const priority = document.getElementById('supPriority').value;
  const el = document.getElementById('supportQueueContainer');
  const count = document.getElementById('supportCount');

  try {
    const qs = new URLSearchParams({ source_role: role, status, priority, search }).toString();
    const data = await apiRequest(`/support/queue?${qs}`);
    const tickets = data.tickets || [];

    if (count) {
      const buyers = tickets.filter((t) => t.source_role === 'buyer').length;
      const sellers = tickets.length - buyers;
      count.textContent = `${tickets.length} conversation${tickets.length === 1 ? '' : 's'} • ${buyers} from buyers • ${sellers} from sellers`;
    }

    if (tickets.length === 0) {
      el.innerHTML = '<div class="card-panel"><p>No matching conversations.</p></div>';
      return;
    }

    el.innerHTML = tickets.map(renderSupportThread).join('');
    bindSupportThreads(el);
  } catch (err) {
    el.innerHTML = `<div class="alert alert-error">${escapeHTML(err.message)}</div>`;
  }
}

function renderSupportThread(t) {
  const msgs = t.messages || [];
  const last = msgs[msgs.length - 1];
  const preview = last ? `${last.sender_name}: ${last.message}` : 'No messages yet';
  const who = t.source_role === 'seller' ? 'Seller' : 'Buyer';
  const avatar = t.source_role === 'seller' ? '🏪' : '🛍️';

  return `
    <div class="thread" data-id="${t.id}">
      <div class="thread-head" role="button" tabindex="0">
        <span class="thread-avatar">${avatar}</span>
        <div class="thread-main">
          <div class="thread-title">
            ${escapeHTML(t.ticket_number)} — ${escapeHTML(t.subject)}
            <span class="badge ${t.source_role === 'seller' ? 'badge-warn' : 'badge-info'}" style="margin-left:0.4rem;">${who}</span>
          </div>
          <div class="thread-preview">${escapeHTML(preview)}</div>
        </div>
        <span class="thread-time">${new Date(t.updated_at || t.created_at).toLocaleDateString('en-IN')}</span>
        <span class="status-chip" title="Priority"><span class="dot ${priorityDot(t.priority)}"></span>${escapeHTML(t.priority)}</span>
        <span class="status-chip" title="Status"><span class="dot ${statusDotClass(t.status)}"></span>${escapeHTML(t.status.replace('_', ' '))}</span>
        <span class="thread-chev">▾</span>
      </div>

      <div class="thread-body">
        <p style="font-size:0.84rem; color:var(--muted); margin-bottom:0.6rem;">
          <strong>${escapeHTML(t.user_name)}</strong> • ${escapeHTML(t.category)}
          ${t.order_code ? `• Order <strong>${escapeHTML(t.order_code)}</strong> (${formatINR(t.order_total)}, payment: ${escapeHTML(t.escrow_status)})` : ''}
        </p>

        <div class="chat-box">
          ${msgs
            .map(
              (m) => `
            <div class="chat-msg ${escapeHTML(m.sender_role)}">
              <small style="font-weight:700;">${escapeHTML(m.sender_name)} (${escapeHTML(m.sender_role)})</small><br />
              ${escapeHTML(m.message)}
            </div>
          `
            )
            .join('')}
        </div>

        <div style="display:flex; gap:0.4rem; flex-wrap:wrap; margin:0.7rem 0 0.55rem;">
          <button type="button" class="btn btn-outline btn-sm macro-btn" data-id="${t.id}" data-text="We have prioritized your courier alert with our logistics hub.">Macro: Courier</button>
          <button type="button" class="btn btn-outline btn-sm macro-btn" data-id="${t.id}" data-text="Your refund review is complete and funds are queued back to the source payment.">Macro: Refund</button>
          <button type="button" class="btn btn-outline btn-sm macro-btn" data-id="${t.id}" data-text="Thanks for your patience — a specialist is looking into this and will update you shortly.">Macro: Holding</button>
        </div>

        <form class="sup-reply-form" data-id="${t.id}" style="display:flex; gap:0.5rem; margin-bottom:0.8rem; flex-wrap:wrap;">
          <input type="text" class="form-control" style="flex:1; min-width:220px;" placeholder="Type your reply..." required />
          <button type="submit" class="btn btn-secondary btn-sm">Send</button>
        </form>

        <div style="display:flex; gap:0.6rem; flex-wrap:wrap; align-items:center;">
          <select class="form-control sup-status-sel" data-id="${t.id}" style="width:150px; min-height:36px;">
            ${['open', 'in_review', 'resolved', 'refunded']
              .map((s) => `<option value="${s}" ${t.status === s ? 'selected' : ''}>${s.replace('_', ' ')}</option>`)
              .join('')}
          </select>
          ${
            t.order_id && t.status !== 'refunded'
              ? `<button type="button" class="btn btn-green btn-sm sup-refund-btn" data-id="${t.id}" data-max="${t.order_total || t.refund_amount || 0}">
                  💸 Issue Refund (max ${formatINR(t.order_total || t.refund_amount || 0)})
                </button>`
              : ''
          }
        </div>
      </div>
    </div>
  `;
}

function priorityDot(priority) {
  switch (priority) {
    case 'critical':
    case 'high':
      return 'dot-red';
    case 'medium':
      return 'dot-amber';
    default:
      return 'dot-teal';
  }
}

function bindSupportThreads(el) {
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

  el.querySelectorAll('.macro-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const input = el.querySelector(`.sup-reply-form[data-id="${btn.dataset.id}"] input`);
      if (input) {
        input.value = btn.dataset.text;
        input.focus();
      }
    });
  });

  el.querySelectorAll('.sup-reply-form').forEach((form) => {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const msg = form.querySelector('input').value.trim();
      if (!msg) return;
      try {
        await apiRequest(`/support/tickets/${form.dataset.id}/reply`, {
          method: 'POST',
          body: JSON.stringify({ message: msg })
        });
        showToast('💬 Reply sent.');
        loadSupportQueue();
      } catch (err) {
        showAlert('supportAlert', err.message, 'error');
      }
    });
  });

  el.querySelectorAll('.sup-status-sel').forEach((sel) => {
    sel.addEventListener('change', async () => {
      try {
        await apiRequest(`/support/tickets/${sel.dataset.id}/status`, {
          method: 'PUT',
          body: JSON.stringify({ status: sel.value })
        });
        showToast('Status updated.');
        loadSupportQueue();
      } catch (err) {
        showAlert('supportAlert', err.message, 'error');
      }
    });
  });

  el.querySelectorAll('.sup-refund-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      refundContext = { ticketId: Number(btn.dataset.id), max: Number(btn.dataset.max) };
      const modal = document.getElementById('refundModal');
      if (!modal) return;
      document.getElementById('refundMaxLine').textContent = `Maximum refundable: ${formatINR(refundContext.max)}`;
      document.getElementById('refundAmount').value = refundContext.max;
      document.getElementById('refundAmount').max = refundContext.max;
      modal.classList.remove('hidden');
      document.getElementById('refundAmount').focus();
    });
  });
}

function setupRefundModal() {
  const modal = document.getElementById('refundModal');
  if (!modal) return;

  document.getElementById('closeRefundModal').onclick = () => {
    modal.classList.add('hidden');
    refundContext = null;
  };
  modal.addEventListener('click', (e) => {
    if (e.target === modal) {
      modal.classList.add('hidden');
      refundContext = null;
    }
  });

  document.getElementById('refundForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!refundContext) return;
    const amount = Number(document.getElementById('refundAmount').value);
    if (!amount || amount <= 0 || amount > refundContext.max) {
      showToast('❌ Enter an amount within the allowed limit.');
      return;
    }
    try {
      const res = await apiRequest(`/support/tickets/${refundContext.ticketId}/refund`, {
        method: 'POST',
        body: JSON.stringify({ refundAmount: amount })
      });
      showToast('💸 ' + res.message);
      modal.classList.add('hidden');
      refundContext = null;
      loadSupportQueue();
    } catch (err) {
      showAlert('supportAlert', err.message, 'error');
    }
  });
}
