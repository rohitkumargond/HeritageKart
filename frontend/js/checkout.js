// ============================================================================
// Enterprise Checkout & UPI/Card Demo Gateway Script (frontend/js/checkout.js)
// Strictly Buyer Only. Supports Cart Checkout & Direct Buy, Coupons, Gift Cards,
// interactive UPI/Card payment simulation, and AML > ₹20,000 notices.
// ============================================================================

let coItems = [];
let coSubtotal = 0;
let coDeliveryFee = 0;
let coCoupon = null;
let coGiftCard = null;
let directBuyInfo = null;

document.addEventListener('DOMContentLoaded', async () => {
  const user = requirePageRole('buyer');
  if (!user) return;

  const params = new URLSearchParams(window.location.search);
  const directPid = params.get('directProductId');
  const directQty = Number(params.get('qty')) || 1;
  if (directPid) {
    directBuyInfo = { productId: Number(directPid), quantity: directQty };
  }

  try {
    const saved = sessionStorage.getItem('heritagekart_coupon');
    if (saved) coCoupon = JSON.parse(saved);
  } catch {
    coCoupon = null;
  }

  await loadCheckoutData();
  setupPaymentMethodToggle();
  setupVoucherButtons();
  setupCheckoutSubmit();
});

async function loadCheckoutData() {
  try {
    const profileRes = await apiRequest('/users/profile');
    const user = profileRes.user;
    document.getElementById('shippingName').value = user.name || '';
    document.getElementById('shippingPhone').value = user.phone || '';
    document.getElementById('shippingAddress').value = user.address || '';
    document.getElementById('billingAddress').value = user.address || '';

    if (directBuyInfo) {
      const pRes = await apiRequest(`/products/${directBuyInfo.productId}`);
      const p = pRes.product;
      coSubtotal = Number(p.price) * directBuyInfo.quantity;
      coDeliveryFee = coSubtotal >= 1999 ? 0 : 150;
      coItems = [{ name: p.name, quantity: directBuyInfo.quantity, item_subtotal: coSubtotal }];
    } else {
      const cartRes = await apiRequest('/cart');
      coItems = cartRes.items || [];
      coSubtotal = Number(cartRes.subtotal || 0);
      coDeliveryFee = Number(cartRes.deliveryFee || 0);
    }

    if (coItems.length === 0) {
      showAlert('checkoutAlert', 'Your cart is empty. Redirecting to catalog...', 'info');
      document.getElementById('placeOrderBtn').disabled = true;
      setTimeout(() => (window.location.href = 'products.html'), 1200);
      return;
    }

    if (coCoupon) {
      document.getElementById('checkoutCouponInput').value = coCoupon.code;
    }

    recalculateCheckoutSummary();
  } catch (err) {
    showAlert('checkoutAlert', err.message, 'error');
  }
}

function recalculateCheckoutSummary() {
  document.getElementById('checkoutItemsList').innerHTML = coItems
    .map(
      (item) => `
      <div class="summary-row" style="border-bottom:1px dashed var(--border); padding-bottom:0.45rem;">
        <span>${escapeHTML(item.name)} × ${item.quantity}</span>
        <strong>${formatINR(item.item_subtotal)}</strong>
      </div>
    `
    )
    .join('');

  const discount = coCoupon ? Number(coCoupon.discountAmount) : 0;
  const preGift = Math.max(0, coSubtotal - discount + coDeliveryFee);
  const giftUsed = coGiftCard ? Math.min(Number(coGiftCard.balance), preGift) : 0;
  const finalTotal = Math.max(0, preGift - giftUsed);
  window.coFinalTotal = finalTotal;

  document.getElementById('checkoutSubtotal').textContent = formatINR(coSubtotal);
  document.getElementById('checkoutShipping').textContent = coDeliveryFee === 0 ? 'FREE' : formatINR(coDeliveryFee);
  document.getElementById('checkoutTotal').textContent = formatINR(finalTotal);

  if (discount > 0) {
    document.getElementById('coDiscountRow').classList.remove('hidden');
    document.getElementById('coDiscount').textContent = `-${formatINR(discount)}`;
  } else {
    document.getElementById('coDiscountRow').classList.add('hidden');
  }

  if (giftUsed > 0) {
    document.getElementById('coGiftRow').classList.remove('hidden');
    document.getElementById('coGift').textContent = `-${formatINR(giftUsed)}`;
  } else {
    document.getElementById('coGiftRow').classList.add('hidden');
  }

  if (finalTotal > 20000) {
    document.getElementById('amlHint').classList.remove('hidden');
  } else {
    document.getElementById('amlHint').classList.add('hidden');
  }
}

function setupVoucherButtons() {
  document.getElementById('checkoutCouponBtn').addEventListener('click', async () => {
    const code = document.getElementById('checkoutCouponInput').value.trim();
    if (!code) {
      coCoupon = null;
      sessionStorage.removeItem('heritagekart_coupon');
      return recalculateCheckoutSummary();
    }
    try {
      const res = await apiRequest('/cart/validate-coupon', {
        method: 'POST',
        body: JSON.stringify({ code, subtotal: coSubtotal })
      });
      coCoupon = res.coupon;
      sessionStorage.setItem('heritagekart_coupon', JSON.stringify(coCoupon));
      showToast('🎟️ ' + res.message);
      recalculateCheckoutSummary();
    } catch (err) {
      showAlert('checkoutAlert', err.message, 'error');
    }
  });

  document.getElementById('applyGiftCardBtn').addEventListener('click', async () => {
    const code = document.getElementById('giftCardInput').value.trim();
    if (!code) {
      coGiftCard = null;
      return recalculateCheckoutSummary();
    }
    try {
      const res = await apiRequest('/cart/validate-giftcard', {
        method: 'POST',
        body: JSON.stringify({ code })
      });
      coGiftCard = res.giftCard;
      showToast('🎁 ' + res.message);
      recalculateCheckoutSummary();
    } catch (err) {
      showAlert('checkoutAlert', err.message, 'error');
    }
  });
}

function setupPaymentMethodToggle() {
  const upiPanel = document.getElementById('upiDemoPanel');
  const cardPanel = document.getElementById('cardDemoPanel');

  document.querySelectorAll('input[name="paymentMethod"]').forEach((radio) => {
    radio.addEventListener('change', () => {
      upiPanel.classList.toggle('hidden', radio.value !== 'UPI');
      cardPanel.classList.toggle('hidden', radio.value !== 'Card');
    });
  });
}

// The QR holds plain demo text, never a real UPI link, so no money can move
function drawDemoQr(el, text) {
  if (!el) return;
  el.innerHTML = '';
  if (window.QRCode) new QRCode(el, { text, width: 120, height: 120 });
  else el.textContent = 'DEMO QR unavailable';
}

// Resolves 'success', or the reason the demo payment failed
function openDemoGateway(method, amount) {
  return new Promise((resolve) => {
    const back = document.createElement('div');
    back.className = 'modal-backdrop';
    back.innerHTML = `
      <div class="modal-card" style="max-width:380px; text-align:center;">
        <h3>HeritageKart Pay <span class="badge badge-warn">DEMO</span></h3>
        <p><strong style="font-size:1.6rem;">${formatINR(amount)}</strong><br />${method} • no real money is taken</p>
        ${method === 'UPI' ? '<div data-qr style="display:flex; justify-content:center; margin:0.8rem 0;"></div>' : '<p>Demo card. Never enter real card details.</p>'}
        <button type="button" class="btn btn-green" style="width:100%;" data-r="success">Simulate Success</button>
        <button type="button" class="btn btn-danger" style="width:100%; margin:0.5rem 0;" data-r="Bank declined (demo)">Simulate Failure</button>
        <button type="button" class="btn btn-outline btn-sm" data-r="Cancelled by buyer">Cancel</button>
      </div>`;
    document.body.appendChild(back);
    drawDemoQr(back.querySelector('[data-qr]'), `HeritageKart DEMO payment of Rs ${amount}. No money is taken.`);
    back.querySelectorAll('[data-r]').forEach((b) => b.addEventListener('click', () => {
      back.remove();
      resolve(b.dataset.r);
    }));
  });
}

function logFailedPayment(method, reason) {
  return apiRequest('/orders/payment-failed', {
    method: 'POST',
    body: JSON.stringify({ method, amount: window.coFinalTotal || 0, reason })
  }).catch(() => {});
}

function setupCheckoutSubmit() {
  document.getElementById('checkoutForm').addEventListener('submit', async (e) => {
    e.preventDefault();

    const name = document.getElementById('shippingName').value.trim();
    const phone = document.getElementById('shippingPhone').value.trim();
    const shipAddr = document.getElementById('shippingAddress').value.trim();
    const billAddr = document.getElementById('billingAddress').value.trim() || shipAddr;
    const paymentMethod = document.querySelector('input[name="paymentMethod"]:checked').value;

    if (paymentMethod === 'UPI' && !document.getElementById('upiIdInput').value.includes('@')) {
      return showAlert('checkoutAlert', 'Please enter a valid UPI ID (e.g., name@okaxis).', 'error');
    }

    const cardBin =
      paymentMethod === 'Card'
        ? document.getElementById('cardNumberInput').value.replace(/\s+/g, '').slice(0, 6) + ' (Demo Card)'
        : null;

    let paid = false;
    try {
      const btn = document.getElementById('placeOrderBtn');
      btn.disabled = true;

      if (paymentMethod !== 'Cash on Delivery') {
        const result = await openDemoGateway(paymentMethod, window.coFinalTotal || 0);
        if (result !== 'success') {
          await logFailedPayment(paymentMethod, result);
          btn.disabled = false;
          return showAlert('checkoutAlert', `Payment failed: ${result}. No order was placed.`, 'error');
        }
        paid = true;
      }

      const data = await apiRequest('/orders', {
        method: 'POST',
        body: JSON.stringify({
          shippingAddress: `${name} (${phone}) — ${shipAddr}`,
          billingAddress: `${name} (${phone}) — ${billAddr}`,
          paymentMethod,
          couponCode: coCoupon ? coCoupon.code : null,
          giftCardCode: coGiftCard ? coGiftCard.code : null,
          cardBin,
          directItem: directBuyInfo
        })
      });

      sessionStorage.removeItem('heritagekart_coupon');
      document.getElementById('checkoutLayout').classList.add('hidden');
      document.getElementById('orderSuccessBox').classList.remove('hidden');
      document.getElementById('orderSuccessDetails').innerHTML = `
        <strong>Order ID:</strong> ${escapeHTML(data.order.order_code)} •
        <strong>Tracking:</strong> ${escapeHTML(data.order.tracking_number)}<br />
        <strong>Payment ID:</strong> ${escapeHTML(data.order.payment_id)} (${escapeHTML(data.order.payment_method)})<br />
        <strong>Total Paid:</strong> ${formatINR(data.order.total_amount)} •
        <strong>Payment Status:</strong> <span class="badge badge-info">${escapeHTML(data.order.escrow_status)}</span>
      `;
      updateCartBadgeCount(0);
    } catch (error) {
      if (paid) logFailedPayment(paymentMethod, error.message);
      showAlert('checkoutAlert', error.message, 'error');
      document.getElementById('placeOrderBtn').disabled = false;
    }
  });
}

document.addEventListener('DOMContentLoaded', () => drawDemoQr(document.getElementById('upiQrBox'), 'HeritageKart DEMO UPI QR. No money is taken.'));
