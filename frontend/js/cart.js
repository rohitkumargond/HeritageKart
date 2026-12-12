// ============================================================================
// Enterprise Cart Script (frontend/js/cart.js)
// Strictly Buyer Only (Guests redirect to login). Supports coupon validation
// and ₹1,999 free insured shipping / ₹150 delivery fee calculations.
// ============================================================================

let cartSubtotal = 0;
let appliedCouponData = null;

document.addEventListener('DOMContentLoaded', () => {
  const user = requirePageRole('buyer');
  if (!user) return;

  // Restore any previously applied coupon in sessionStorage
  try {
    const saved = sessionStorage.getItem('heritagekart_coupon');
    if (saved) appliedCouponData = JSON.parse(saved);
  } catch {
    appliedCouponData = null;
  }

  loadCartPage();

  document.getElementById('applyCouponBtn').addEventListener('click', handleApplyCoupon);
  document.getElementById('proceedCheckoutBtn').addEventListener('click', () => {
    window.location.href = 'checkout.html';
  });
});

async function loadCartPage() {
  const container = document.getElementById('cartItemsContainer');
  try {
    const data = await apiRequest('/cart');
    cartSubtotal = Number(data.subtotal || 0);

    // Re-validate active coupon if subtotal changed
    if (appliedCouponData && cartSubtotal > 0) {
      try {
        const res = await apiRequest('/cart/validate-coupon', {
          method: 'POST',
          body: JSON.stringify({ code: appliedCouponData.code, subtotal: cartSubtotal })
        });
        appliedCouponData = res.coupon;
        sessionStorage.setItem('heritagekart_coupon', JSON.stringify(appliedCouponData));
        document.getElementById('couponInput').value = appliedCouponData.code;
        document.getElementById('couponFeedback').innerHTML = `<span style="color:var(--dark-green); font-weight:700;">✓ ${escapeHTML(res.message)}</span>`;
      } catch {
        appliedCouponData = null;
        sessionStorage.removeItem('heritagekart_coupon');
        document.getElementById('couponFeedback').innerHTML = '';
      }
    }

    renderCartItems(data.items, data.subtotal, data.deliveryFee, data.totalItems);
  } catch (error) {
    container.innerHTML = `<div class="alert alert-error">${escapeHTML(error.message)}</div>`;
  }
}

async function handleApplyCoupon() {
  const code = document.getElementById('couponInput').value.trim();
  const feedback = document.getElementById('couponFeedback');
  if (!code) {
    appliedCouponData = null;
    sessionStorage.removeItem('heritagekart_coupon');
    feedback.innerHTML = '';
    loadCartPage();
    return;
  }

  try {
    const res = await apiRequest('/cart/validate-coupon', {
      method: 'POST',
      body: JSON.stringify({ code, subtotal: cartSubtotal })
    });
    appliedCouponData = res.coupon;
    sessionStorage.setItem('heritagekart_coupon', JSON.stringify(appliedCouponData));
    feedback.innerHTML = `<span style="color:var(--dark-green); font-weight:700;">✓ ${escapeHTML(res.message)}</span>`;
    loadCartPage();
  } catch (err) {
    appliedCouponData = null;
    sessionStorage.removeItem('heritagekart_coupon');
    feedback.innerHTML = `<span style="color:#B91C1C; font-weight:600;">${escapeHTML(err.message)}</span>`;
    loadCartPage();
  }
}

function renderCartItems(items, subtotal, deliveryFee, totalItems) {
  const container = document.getElementById('cartItemsContainer');
  const checkoutBtn = document.getElementById('proceedCheckoutBtn');
  updateCartBadgeCount(totalItems);

  if (!items || items.length === 0) {
    container.innerHTML = `
      <div style="text-align:center; padding:2rem 1rem;">
        <p style="font-size:1.08rem; margin-bottom:1rem;">Your HeritageKart cart is empty.</p>
        <a href="products.html" class="btn btn-primary">Explore Handicrafts</a>
      </div>
    `;
    document.getElementById('summaryItemCount').textContent = '0';
    document.getElementById('summarySubtotal').textContent = '₹0';
    document.getElementById('summaryShipping').textContent = '₹0';
    document.getElementById('summaryTotal').textContent = '₹0';
    document.getElementById('summaryDiscountRow').classList.add('hidden');
    checkoutBtn.disabled = true;
    return;
  }

  checkoutBtn.disabled = false;
  const discount = appliedCouponData ? Number(appliedCouponData.discountAmount) : 0;
  const total = Math.max(0, subtotal - discount + deliveryFee);

  document.getElementById('summaryItemCount').textContent = totalItems;
  document.getElementById('summarySubtotal').textContent = formatINR(subtotal);
  document.getElementById('summaryShipping').textContent = deliveryFee === 0 ? 'FREE' : formatINR(deliveryFee);
  document.getElementById('summaryTotal').textContent = formatINR(total);

  if (discount > 0) {
    document.getElementById('summaryDiscountRow').classList.remove('hidden');
    document.getElementById('summaryDiscount').textContent = `-${formatINR(discount)}`;
  } else {
    document.getElementById('summaryDiscountRow').classList.add('hidden');
  }

  container.innerHTML = items
    .map(
      (item) => `
      <div class="cart-item">
        <img src="${escapeHTML(item.image)}" alt="${escapeHTML(item.name)}" />
        <div>
          <a href="product-details.html?id=${item.product_id}" style="font-weight:700; color:var(--maroon);">
            ${escapeHTML(item.name)}
          </a>
          <p style="font-size:0.84rem; color:var(--muted);">
            State: ${escapeHTML(item.state)} • Unit: ${formatINR(item.price)} • Dispatch: ${item.dispatch_hours}h ${item.dispatch_minutes}m
          </p>
          <div style="display:flex; align-items:center; gap:0.75rem; margin-top:0.55rem; flex-wrap:wrap;">
            <div class="qty-selector">
              <button type="button" class="qty-dec" data-id="${item.cart_id}" data-qty="${item.quantity}">−</button>
              <input type="text" value="${item.quantity}" readonly />
              <button type="button" class="qty-inc" data-id="${item.cart_id}" data-qty="${item.quantity}" data-stock="${item.stock}">+</button>
            </div>
            <button type="button" class="btn btn-danger btn-sm remove-btn" data-id="${item.cart_id}">Remove</button>
          </div>
        </div>
        <div style="text-align:right;">
          <strong style="font-size:1.08rem;">${formatINR(item.item_subtotal)}</strong>
        </div>
      </div>
    `
    )
    .join('');

  container.querySelectorAll('.qty-dec').forEach((btn) => {
    btn.addEventListener('click', () => updateQty(Number(btn.dataset.id), Number(btn.dataset.qty) - 1));
  });
  container.querySelectorAll('.qty-inc').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = Number(btn.dataset.qty) + 1;
      if (next > Number(btn.dataset.stock)) return showToast(`Only ${btn.dataset.stock} available.`);
      updateQty(Number(btn.dataset.id), next);
    });
  });
  container.querySelectorAll('.remove-btn').forEach((btn) => {
    btn.addEventListener('click', () => removeCartRow(Number(btn.dataset.id)));
  });
}

async function updateQty(cartId, qty) {
  try {
    await apiRequest(`/cart/${cartId}`, { method: 'PUT', body: JSON.stringify({ quantity: qty }) });
    loadCartPage();
  } catch (err) {
    showAlert('cartAlert', err.message, 'error');
  }
}

async function removeCartRow(cartId) {
  try {
    await apiRequest(`/cart/${cartId}`, { method: 'DELETE' });
    showToast('Item removed from cart.');
    loadCartPage();
  } catch (err) {
    showAlert('cartAlert', err.message, 'error');
  }
}
