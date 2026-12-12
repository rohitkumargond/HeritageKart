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

async function runPaymentDemoAnimation(paymentMethod) {
  if (paymentMethod === 'Cash on Delivery') return;
  const modal = document.getElementById('paymentGatewayModal');
  const bar = document.getElementById('gatewayProgressBar');
  const msg = document.getElementById('gatewayModalMsg');

  modal.classList.remove('hidden');
  msg.textContent =
    paymentMethod === 'UPI'
      ? `Verifying UPI VPA (${document.getElementById('upiIdInput').value.trim()})...`
      : 'Authorizing card details & 3D Secure...';
  bar.style.width = '45%';

  await new Promise((r) => setTimeout(r, 550));
  msg.textContent = 'Securing your payment...';
  bar.style.width = '100%';
  await new Promise((r) => setTimeout(r, 450));
  modal.classList.add('hidden');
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

    try {
      const btn = document.getElementById('placeOrderBtn');
      btn.disabled = true;

      await runPaymentDemoAnimation(paymentMethod);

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
      document.getElementById('paymentGatewayModal').classList.add('hidden');
      showAlert('checkoutAlert', error.message, 'error');
      document.getElementById('placeOrderBtn').disabled = false;
    }
  });
}
