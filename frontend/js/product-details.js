// ============================================================================
// Enterprise Product Details Script (frontend/js/product-details.js)
// Displays MRP Discount, Dispatch Cutoff, Seller (name + verified tick +
// state), Add to Cart + Direct Buy, Authenticity Proof & Reviews.
// ============================================================================

document.addEventListener('DOMContentLoaded', () => {
  if (!requireStorefrontAccess()) return;

  const params = new URLSearchParams(window.location.search);
  const productId = params.get('id');

  if (!productId) {
    document.getElementById('productDetailContainer').innerHTML =
      '<div class="alert alert-error">No product selected.</div>';
    return;
  }

  loadProductDetails(productId);
  setupReviewSubmission(productId);
});

function renderStars(rating) {
  const full = Math.floor(rating);
  const half = rating % 1 >= 0.5;
  let html = '';
  for (let i = 1; i <= 5; i++) {
    if (i <= full) html += '<span class="star filled">★</span>';
    else if (i === full + 1 && half) html += '<span class="star filled">½</span>';
    else html += '<span class="star empty">☆</span>';
  }
  return html;
}

async function loadProductDetails(productId) {
  const container = document.getElementById('productDetailContainer');
  try {
    const data = await apiRequest(`/products/${productId}`);
    const p = data.product;
    const inStock = Number(p.stock) > 0;
    const mrp = Number(p.mrp || p.price);
    const price = Number(p.price);
    const discountPct = mrp > price ? Math.round(((mrp - price) / mrp) * 100) : 0;

    container.innerHTML = `
      <div class="detail-grid">
        <div class="detail-image-card">
          <img src="${escapeHTML(p.image)}" alt="${escapeHTML(p.name)}" onerror="this.onerror=null;this.src='/images/home-decor.svg';" />
        </div>

        <div class="detail-info-card">
          <div style="display:flex; gap:0.5rem; flex-wrap:wrap; margin-bottom:0.75rem;">
            <span class="badge badge-state">📍 ${escapeHTML(p.state)}</span>
            <span class="badge badge-category">${escapeHTML(p.category)}</span>
            <div class="rating-summary"><span class="stars">${renderStars(p.avg_rating || 4.7)}</span><span class="count">(${p.review_count || 0})</span></div>
          </div>

          <h1>${escapeHTML(p.name)}</h1>

          <div class="price-row" style="margin:0.8rem 0;">
            <span style="font-size:2rem; font-weight:800; color:var(--maroon);">${formatINR(price)}</span>
            ${discountPct > 0 ? `<span class="product-mrp" style="font-size:1.1rem;">${formatINR(mrp)}</span><span class="product-off" style="font-size:0.95rem;">Save ${discountPct}%</span>` : ''}
          </div>

          <span class="badge ${inStock ? 'badge-verified' : 'badge-danger'}" style="margin-bottom:0.85rem;">
            ${inStock ? `✓ In Stock (${p.stock} available) • Ships within ${p.dispatch_hours || 24}h ${p.dispatch_minutes || 0}m` : '✗ Currently Out of Stock'}
          </span>

          <p style="color:var(--ink); margin-bottom:1rem;">${escapeHTML(p.description)}</p>

          <!-- Seller: name + verified tick + state only -->
          <div class="seller-line" style="display:flex; align-items:center; gap:0.55rem; flex-wrap:wrap; padding:0.7rem 0.85rem; border:1px solid var(--border); border-radius:10px; background:var(--cream); margin-bottom:1rem;">
            <span class="avatar-dot" style="background:var(--gold-soft);">👨‍🎨</span>
            <div style="line-height:1.35;">
              <strong style="font-size:0.95rem;">
                ${escapeHTML(p.store_name || p.artisan_name)}
                ${p.seller_kyc_status === 'verified' ? '<span class="verified-tick" title="Verified Seller">✓</span>' : ''}
              </strong>
              <div style="font-size:0.8rem; color:var(--muted);">📍 ${escapeHTML(p.state)}</div>
            </div>
          </div>
          

          <div class="qty-row">
            <label style="font-weight:700; color:var(--maroon);">Qty:</label>

            <div class="qty-selector">
              <button id="qtyMinus" type="button">−</button>
              <input id="qtyInput" type="number" value="1" min="1" max="${Math.max(p.stock, 1)}" />
              <button id="qtyPlus" type="button">+</button>
            </div>
            <button id="detailAddCartBtn" class="btn btn-primary" ${!inStock ? 'disabled' : ''}>
              ${inStock ? '🛒 Add to Cart' : 'Out of Stock'}
            </button>
            
            <button id="directBuyBtn" class="btn btn-green" ${!inStock ? 'disabled' : ''}>
              ⚡ Direct Buy
            </button>
            <button id="detailWishBtn" type="button" class="btn btn-outline btn-sm">♥ Save</button>
            
<div class="pincode-box pincode-compact">
  <div class="pincode-heading">
    <span>🚚</span>
    <div>
      <strong>Check Delivery Availability</strong>
      <small>Enter your PIN code for an estimated delivery date.</small>
    </div>
  </div>

  <form id="pincodeForm" class="pincode-form">
    <input
      type="text"
      id="deliveryPincode"
      class="form-control"
      placeholder="6-digit PIN code"
      maxlength="6"
      inputmode="numeric"
      pattern="[1-9][0-9]{5}"
      required
    />
    <button type="submit" class="btn btn-secondary">Check</button>
  </form>

  <div id="pincodeResult" aria-live="polite"></div>
</div>

            
          </div>
        </div>
      </div>
    `;

    const qtyInput = document.getElementById('qtyInput');
    document.getElementById('qtyMinus').onclick = () => {
      const v = Number(qtyInput.value) || 1;
      if (v > 1) qtyInput.value = v - 1;
    };
    document.getElementById('qtyPlus').onclick = () => {
      const v = Number(qtyInput.value) || 1;
      if (v < p.stock) qtyInput.value = v + 1;
    };

    document.getElementById('detailAddCartBtn').onclick = async () => {
      const qty = Math.max(1, Math.min(Number(qtyInput.value) || 1, p.stock));
      try {
        await addItemToCart(p, qty);
      } catch (err) {
        showToast('❌ ' + err.message);
      }
    };

    document.getElementById('directBuyBtn').onclick = () => {
      const qty = Math.max(1, Math.min(Number(qtyInput.value) || 1, p.stock));
      handleDirectBuy(p.id, qty);
    };

    document.getElementById('detailWishBtn').onclick = () => toggleWishlist(p.id);

    // Know the Heritage & Audit Authenticity Proof
    document.getElementById('heritageStoryText').textContent = p.heritage_story;
    document.getElementById('artisanNameText').innerHTML = `${escapeHTML(p.artisan_name)}${p.seller_kyc_status === 'verified' ? VERIFIED_TICK : ''} (${escapeHTML(p.store_name)})`;
    document.getElementById('authenticityProofText').innerHTML = `
      Origin State: <strong>${escapeHTML(p.state)}</strong> •
      Quality Score: <strong>${p.compliance_score || 95}/100</strong>
    `;
    document.getElementById('heritageStorySection').classList.remove('hidden');

    // Pincode delivery estimate removed
    // Public PIN-code delivery checker for Guests and Buyers.
const pincodeForm = document.getElementById('pincodeForm');

pincodeForm?.addEventListener('submit', async (event) => {
  event.preventDefault();

  const pinInput = document.getElementById('deliveryPincode');
  const result = document.getElementById('pincodeResult');
  const pin = pinInput.value.trim();
  const submitButton = pincodeForm.querySelector('button[type="submit"]');

  if (!/^[1-9][0-9]{5}$/.test(pin)) {
    result.innerHTML = `
      <p class="pincode-error">
        Please enter a valid 6-digit Indian PIN code.
      </p>
    `;
    return;
  }

  submitButton.disabled = true;
  submitButton.textContent = 'Checking...';

  try {
    const response = await apiRequest(
      `/products/${p.id}/pincode/${encodeURIComponent(pin)}`
    );

    const estimate = response.estimate;

    result.innerHTML = `
      <div class="pincode-success">
        <strong>✓ Delivery estimate available</strong>

        <div class="pincode-detail-row">
          <span>PIN Code</span>
          <strong>${escapeHTML(estimate.pincode)}</strong>
        </div>

        <div class="pincode-detail-row">
          <span>Delivery region</span>
          <strong>${escapeHTML(estimate.zone)}</strong>
        </div>

        <div class="pincode-detail-row">
          <span>Estimated arrival</span>
          <strong>${escapeHTML(estimate.estimatedDate)}</strong>
        </div>

        <div class="pincode-detail-row">
          <span>Estimated transit</span>
          <strong>${estimate.estimatedDays} days</strong>
        </div>

        <div class="pincode-detail-row">
          <span>Dispatch window</span>
          <strong>${escapeHTML(estimate.dispatchWindow)}</strong>
        </div>

        <p class="pincode-benefits">
          ✓ Insured Delivery &nbsp; ✓ COD Available
        </p>
      </div>
    `;
  } catch (error) {
    result.innerHTML = `
      <p class="pincode-error">${escapeHTML(error.message)}</p>
    `;
  } finally {
    submitButton.disabled = false;
    submitButton.textContent = 'Check';
  }
});
    renderReviewsList(data.reviews || []);
    document.getElementById('reviewsSection').classList.remove('hidden');
  } catch (error) {
    container.innerHTML = `<div class="alert alert-error">${escapeHTML(error.message)}</div>`;
  }
}

function renderReviewsList(reviews) {
  const listEl = document.getElementById('reviewsList');
  if (reviews.length === 0) {
    listEl.innerHTML = '<div class="review-card"><p>No reviews yet. Be the first verified Buyer to review!</p></div>';
    return;
  }

  listEl.innerHTML = reviews
    .map((rev) => {
      const starsHtml = renderStars(rev.rating);
      return `
        <div class="review-card">
          <div style="display:flex; justify-content:space-between; margin-bottom:0.35rem;">
            <strong>${escapeHTML(rev.reviewer_name)}</strong>
            <span class="rating-stars">${starsHtml}</span>
          </div>
          <p style="margin-bottom:0.3rem;">${escapeHTML(rev.comment)}</p>
          <small style="color:var(--muted);">Reviewed ${new Date(rev.created_at).toLocaleDateString('en-IN')}</small>
        </div>
      `;
    })
    .join('');
}

function setupReviewSubmission(productId) {
  const form = document.getElementById('reviewForm');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const user = getStoredUser();
    if (!getAuthToken() || !user) {
      showAlert('reviewAlert', 'Please sign in as a Buyer to publish a review.', 'info');
      return;
    }
    if (user.role !== 'buyer') {
      showAlert('reviewAlert', 'Only authenticated Buyers may post product reviews.', 'error');
      return;
    }

    const rating = Number(document.getElementById('reviewRating').value);
    const comment = document.getElementById('reviewComment').value.trim();

    try {
      await apiRequest(`/products/${productId}/reviews`, {
        method: 'POST',
        body: JSON.stringify({ rating, comment })
      });
      showAlert('reviewAlert', 'Thank you! Your review has been published.', 'success');
      document.getElementById('reviewComment').value = '';
      loadProductDetails(productId);
    } catch (error) {
      showAlert('reviewAlert', error.message, 'error');
    }
  });
}

// Real units sold in the last 14 days; shown only when something has sold
document.addEventListener('DOMContentLoaded', () => {
  const id = new URLSearchParams(window.location.search).get('id');
  if (!id) return;
  const show = async () => {
    const title = document.querySelector('main h1');
    if (!title) return;
    try {
      const { sold } = await apiRequest(`/sold/${encodeURIComponent(id)}`);
      let line = document.getElementById('soldCount');
      if (!line) {
        title.insertAdjacentHTML('afterend', '<p id="soldCount" class="sold-count"></p>');
        line = document.getElementById('soldCount');
      }
      line.textContent = sold > 0 ? `🔥 ${sold} sold in the last 2 weeks` : '';
    } catch { /* the page works without this line */ }
  };
  setTimeout(show, 1500);
  setInterval(show, 30000);
});
