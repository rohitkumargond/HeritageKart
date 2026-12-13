// ============================================================================
// HeritageKart Enterprise Shared API, RBAC Navigation, Wishlist & Assistant
// (frontend/js/api.js)
// Enforces Guest restrictions (redirecting Cart/Buy/Account actions to login),
// dynamic role-aware navbar (hides My Dashboard & Admin before login),
// global announcements, notifications, wishlist, and Heritage Assistant.
// ============================================================================

const isExpressOrigin =
  window.location.protocol.startsWith('http') &&
  window.location.port !== '5500' &&
  window.location.port !== '5501' &&
  window.location.port !== '3000';

const API_BASE_URL = isExpressOrigin ? '/api' : 'http://localhost:5000/api';
// Resolve uploaded images from the backend, including when using VS Code Live Server.
function resolveImageUrl(imagePath) {
  if (!imagePath) return '/images/home-decor.svg';

  const value = String(imagePath).trim();

  if (/^(https?:|data:|blob:)/i.test(value)) {
    return value;
  }

  const backendOrigin = API_BASE_URL.replace(/\/api\/?$/, '');
  const cleanPath = value.replace(/^\/+/, '');

  return `${backendOrigin}/${cleanPath}`;
}

const TOKEN_KEY = 'heritagekart_token';
const USER_KEY = 'heritagekart_user';
const GUEST_WISHLIST_KEY = 'heritagekart_guest_wishlist';
const DISMISSED_ANNOUNCE_KEY = 'heritagekart_dismissed_announce';

const AVATAR_ICONS = {
  lotus: '🪷',
  peacock: '🦚',
  artisan: '🎨',
  potter: '🏺',
  crown: '👑',
  shield: '🛡️',
  diya: '🪔'
};

const ROLE_PORTALS = {
  buyer: { url: 'dashboard.html', label: 'Dashboard' },
  seller: { url: 'seller.html', label: 'Dashboard' },
  admin: { url: 'admin.html', label: 'Dashboard' },
  support: { url: 'support.html', label: 'Dashboard' },
  finops: { url: 'finops.html', label: 'Dashboard' }
};

// Internal staff & sellers work from their own dashboard only — no storefront browsing.
const STAFF_ROLES = ['seller', 'admin', 'support', 'finops'];

function isStaffRole(user) {
  return !!(user && STAFF_ROLES.includes(user.role));
}

/**
 * Storefront guard: staff/sellers opening a shopping page directly
 * (index, products, product-details, cart, checkout, wishlist) are
 * sent back to their own dashboard.
 */
function requireStorefrontAccess() {
  const token = getAuthToken();
  const user = getStoredUser();
  if (token && user && isStaffRole(user)) {
    showToast('🔒 This area is for shoppers. Opening your dashboard…');
    window.location.href = ROLE_PORTALS[user.role]?.url || 'admin.html';
    return false;
  }
  return true;
}

// ----------------------------------------------------------------------------
// 1. Auth & Session Helpers
// ----------------------------------------------------------------------------

function getAuthToken() {
  return localStorage.getItem(TOKEN_KEY);
}

function getStoredUser() {
  try {
    return JSON.parse(localStorage.getItem(USER_KEY));
  } catch {
    return null;
  }
}

function saveAuthSession(token, user) {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
  applyThemePreference(user?.theme_pref);
}

function logoutUser() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
  window.location.href = 'index.html';
}

function applyThemePreference(theme) {
  if (theme === 'contrast') {
    document.body.classList.add('theme-contrast');
  } else {
    document.body.classList.remove('theme-contrast');
  }
}

/**
 * Enforces page-level role isolation on portals.
 */
function requirePageRole(expectedRole) {
  const token = getAuthToken();
  const user = getStoredUser();
  if (!token || !user) {
    window.location.href = `login.html?redirect=${encodeURIComponent(window.location.pathname.split('/').pop() || 'index.html')}`;
    return null;
  }
  if (user.role !== expectedRole) {
    const portal = ROLE_PORTALS[user.role]?.url || 'index.html';
    window.location.href = portal;
    return null;
  }
  return user;
}

// ----------------------------------------------------------------------------
// 2. REST API Fetch Wrapper
// ----------------------------------------------------------------------------

async function apiRequest(endpoint, options = {}) {
  const token = getAuthToken();
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {})
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const response = await fetch(`${API_BASE_URL}${endpoint}`, {
    ...options,
    headers
  });

  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.message || 'Server request failed.');
  }
  return data;
}

// ----------------------------------------------------------------------------
// 3. UI Helpers
// ----------------------------------------------------------------------------

function formatINR(amount) {
  return '₹' + Number(amount || 0).toLocaleString('en-IN');
}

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

function escapeHTML(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function showToast(message) {
  let toastEl = document.getElementById('toast');
  if (!toastEl) {
    toastEl = document.createElement('div');
    toastEl.id = 'toast';
    toastEl.className = 'toast-box';
    document.body.appendChild(toastEl);
  }
  toastEl.textContent = message;
  toastEl.classList.add('show');
  setTimeout(() => toastEl.classList.remove('show'), 3000);
}

function showAlert(containerId, message, type = 'error') {
  const box = document.getElementById(containerId);
  if (!box) return;
  box.innerHTML = `<div class="alert alert-${type}">${escapeHTML(message)}</div>`;
}

// ----------------------------------------------------------------------------
// 4. Guest-Restricted Cart & Direct Buy + Wishlist Actions
// ----------------------------------------------------------------------------

function getGuestWishlist() {
  try {
    return JSON.parse(localStorage.getItem(GUEST_WISHLIST_KEY)) || [];
  } catch {
    return [];
  }
}

async function toggleWishlist(productId) {
  const token = getAuthToken();
  const user = getStoredUser();

  if (token && user && user.role === 'buyer') {
    const res = await apiRequest(`/orders/wishlist/${productId}`, { method: 'POST' });
    showToast(res.saved ? '♥ Saved to your Wishlist!' : 'Removed from Wishlist.');
    return res.saved;
  }

  // Guests can save wishlist locally
  let list = getGuestWishlist();
  const exists = list.includes(productId);
  list = exists ? list.filter((id) => id !== productId) : [...list, productId];
  localStorage.setItem(GUEST_WISHLIST_KEY, JSON.stringify(list));
  showToast(exists ? 'Removed from Wishlist.' : '♥ Saved to Wishlist!');
  return !exists;
}

/**
 * Cart & Direct Buy STRICTLY block Guests (redirects to login.html)
 * and non-Buyer roles (Seller, Officer, Admin, Support, FinOps).
 */
async function addItemToCart(productObj, quantity = 1) {
  const token = getAuthToken();
  const user = getStoredUser();

  if (!token || !user) {
    showToast('🔐 Please sign in as a Buyer to add items to Cart.');
    setTimeout(() => {
      window.location.href = `login.html?redirect=${encodeURIComponent(window.location.href)}`;
    }, 650);
    return;
  }

  if (user.role !== 'buyer') {
    showToast(`⛔ ${user.role.replace('_', ' ')} accounts cannot perform Buyer purchases.`);
    return;
  }

  const res = await apiRequest('/cart', {
    method: 'POST',
    body: JSON.stringify({ productId: productObj.id, quantity })
  });
  updateCartBadgeCount(res.totalItems);
  showToast(`🛒 ${productObj.name} added to cart!`);
}

function handleDirectBuy(productId, quantity = 1) {
  const token = getAuthToken();
  const user = getStoredUser();
  if (!token || !user) {
    window.location.href = `login.html?redirect=${encodeURIComponent(`checkout.html?directProductId=${productId}&qty=${quantity}`)}`;
    return;
  }
  if (user.role !== 'buyer') {
    showToast(`⛔ ${user.role.replace('_', ' ')} accounts cannot make purchases.`);
    return;
  }
  window.location.href = `checkout.html?directProductId=${productId}&qty=${quantity}`;
}

function updateCartBadgeCount(count) {
  const badge = document.getElementById('cartCountBadge');
  if (!badge) return;

  const total = Number(count) || 0;

  badge.textContent = total;
  badge.classList.toggle('hidden', total <= 0);
  badge.setAttribute('aria-label', `${total} items in cart`);
}

async function refreshCartBadge() {
  const token = getAuthToken();
  const user = getStoredUser();
  if (!token || !user || user.role !== 'buyer') {
    updateCartBadgeCount(0);
    return;
  }
  try {
    const data = await apiRequest('/cart');
    updateCartBadgeCount(data.totalItems || 0);
  } catch {
    updateCartBadgeCount(0);
  }
}

// ----------------------------------------------------------------------------
// 5. Product Card Builder (Verified Badge, NEW Flag, MRP Discount, PIN Modal)
// ----------------------------------------------------------------------------

function createProductCardHTML(product) {
  const outOfStock = Number(product.stock) <= 0;
  const mrp = Number(product.mrp || product.price);
  const price = Number(product.price);
  const discountPct = mrp > price ? Math.round(((mrp - price) / mrp) * 100) : 0;
  const wishlisted = getGuestWishlist().includes(product.id);

  return `
    <article class="product-card">
      <div class="product-img-wrap">
        <a href="product-details.html?id=${product.id}">
          <img loading="lazy" decoding="async" src="${escapeHTML(product.image)}" alt="${escapeHTML(product.name)}" onerror="this.onerror=null;this.src='/images/home-decor.svg';" />
        </a>
        <span class="product-state-tag">📍 ${escapeHTML(product.state)}</span>
        <button type="button" class="wishlist-float-btn wishlist-btn" data-id="${product.id}" title="Save to Wishlist">
          ${wishlisted ? '❤️' : '🤍'}
        </button>
      </div>
      <div class="product-body">
        <div class="product-meta">
          <span class="badge badge-category">${escapeHTML(product.category)}</span>
        </div>
        <a href="product-details.html?id=${product.id}">
          <h3 class="product-title">${escapeHTML(product.name)}</h3>
        </a>
        <p class="product-artisan">
          By ${escapeHTML(product.artisan_name)}${product.seller_kyc_status === 'verified' ? VERIFIED_TICK : ''} • <span class="rating-summary"><span class="stars">${renderStars(product.avg_rating || 4.7)}</span><span class="count">(${product.review_count || 0})</span></span>
        </p>
        <p style="font-size:0.78rem; color:var(--dark-green); margin-bottom:0.55rem;">
          ⏱ Dispatch cutoff: ${product.dispatch_hours || 24}h ${product.dispatch_minutes || 0}m
        </p>

        <div class="price-row" style="margin-bottom:0.55rem;">
          <span class="product-price">${formatINR(price)}</span>
          ${discountPct > 0 ? `<span class="product-mrp">${formatINR(mrp)}</span><span class="product-off">${discountPct}% off</span>` : ''}
        </div>

        <div class="product-footer">
          <button
            type="button"
            class="btn btn-primary btn-sm add-cart-btn"
            data-product='${escapeHTML(JSON.stringify({ id: product.id, name: product.name, price: product.price, stock: product.stock }))}'
            ${outOfStock ? 'disabled style="opacity:0.55;cursor:not-allowed;"' : ''}
          >
            ${outOfStock ? 'Out of Stock' : '+ Add to Cart'}
          </button>
        </div>
      </div>
    </article>
  `;
}

function bindAddToCartButtons(containerEl) {
  if (!containerEl) return;

  containerEl.querySelectorAll('.add-cart-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const productData = JSON.parse(btn.getAttribute('data-product'));
      try {
        await addItemToCart(productData, 1);
      } catch (error) {
        showToast('❌ ' + error.message);
      }
    });
  });

  containerEl.querySelectorAll('.wishlist-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = Number(btn.dataset.id);
      try {
        const saved = await toggleWishlist(id);
        btn.textContent = saved ? '❤️' : '🤍';
      } catch (err) {
        showToast('❌ ' + err.message);
      }
    });
  });
}

// ----------------------------------------------------------------------------
// 6. Dynamic Role-Aware Navbar, Broadcasts, Notifications & Heritage Assistant
// ----------------------------------------------------------------------------

async function loadGlobalAnnouncementBanner() {
  if (document.getElementById('globalBroadcastBar')) return;
  try {
    const data = await apiRequest('/products/announcements');
    const list = data.announcements || [];
    if (list.length === 0) return;

    const latest = list[0];
    const dismissedId = sessionStorage.getItem(DISMISSED_ANNOUNCE_KEY);
    if (String(dismissedId) === String(latest.id)) return;

    const bar = document.createElement('div');
    bar.id = 'globalBroadcastBar';
    bar.className = 'broadcast-banner';
    bar.innerHTML = `
      <div class="container broadcast-inner">
        <span><strong>${escapeHTML(latest.title)}:</strong> ${escapeHTML(latest.message)}</span>
        <button type="button" id="dismissBroadcastBtn" class="btn btn-outline btn-sm">Dismiss</button>
      </div>
    `;

    const header = document.querySelector('header.navbar');
    if (header) header.insertAdjacentElement('beforebegin', bar);
    document.getElementById('dismissBroadcastBtn').addEventListener('click', () => {
      sessionStorage.setItem(DISMISSED_ANNOUNCE_KEY, String(latest.id));
      bar.remove();
    });
  } catch {
    // Non-blocking if backend offline
  }
}

function hideSearchSuggestions() {
  document.querySelectorAll('.nav-search-suggestions').forEach((b) => b.classList.add('hidden'));
}

function initAssistantWidget() {
  if (document.getElementById('heritageAssistantFab')) return;
  if (['seller', 'admin', 'finops', 'support'].includes(getStoredUser()?.role)) return;
  const fab = document.createElement('button');
  fab.id = 'heritageAssistantFab';
  fab.className = 'assistant-fab';
  fab.type = 'button';
  fab.setAttribute('aria-label', 'Namaste — HeritageKart Assistant');
  fab.title = 'Namaste! How can I help you?';

  fab.innerHTML = `
  <span class="assistant-pray-icon" aria-hidden="true">🦚</span>
`;

  const drawer = document.createElement('div');
  drawer.id = 'heritageAssistantDrawer';
  drawer.className = 'assistant-drawer hidden';
  drawer.innerHTML = `
    <div class="assistant-head">
  <div class="assistant-identity">
    <span class="assistant-avatar">
  <img src="/images/assistant.png" alt="HeritageKart Assistant" />
</span>
    <div>
      <strong>HeritageKart Assistant</strong>
      <small>Namaste! We're here to help</small>
    </div>
  </div>
  <button type="button" id="closeAssistantBtn" aria-label="Close">✕</button>
</div>

    <div id="assistantMessages" class="assistant-body"></div>
    <form id="assistantForm" style="display:flex; gap:0.4rem; padding:0.65rem; border-top:1px solid var(--border); background:#FFF;">
      <input id="assistantInput" type="text" class="form-control" style="min-height:36px; font-size:0.85rem;" placeholder="Ask me anything about crafts…" required />
      <button type="submit" class="btn btn-primary btn-sm">Ask</button>
    </form>
    <div class="assistant-suggestions">
      <button type="button" class="btn btn-outline btn-sm" data-q="show me pottery">🏺 Pottery</button>
      <button type="button" class="btn btn-outline btn-sm" data-q="how to order">📦 How to order</button>
      <button type="button" class="btn btn-outline btn-sm" data-q="coupon code">🎟️ Offers</button>
      <button type="button" class="btn btn-outline btn-sm" data-q="delivery estimate">🚚 Delivery</button>
    </div>
  `;

  document.body.appendChild(fab);
  document.body.appendChild(drawer);

  const user = getStoredUser();
  const greeting =
    (user && user.name
      ? `Namaste, ${escapeHTML(user.name.split(' ')[0])}! 🙏`
      : 'Namaste! 🙏') +
    "Welcome to HeritageKart. I can help you discover authentic Indian handicrafts, find gifts, understand delivery and manage your shopping. What would you like to explore?"; document.getElementById('assistantMessages').innerHTML = `
    <div class="chat-msg support_agent" style="max-width:100%; margin-bottom:0.5rem;">${greeting}</div>
  `;

  fab.onclick = () => drawer.classList.toggle('hidden');
  document.getElementById('closeAssistantBtn').onclick = () => drawer.classList.add('hidden');

  drawer.querySelectorAll('.assistant-suggestions button').forEach((b) => {
    b.addEventListener('click', () => {
      document.getElementById('assistantInput').value = b.dataset.q;
      document.getElementById('assistantForm').requestSubmit();
    });
  });

  document.getElementById('assistantForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const q = document.getElementById('assistantInput').value.trim();
    if (!q) return;
    const msgBox = document.getElementById('assistantMessages');
    msgBox.innerHTML += `<div class="chat-msg user" style="max-width:100%; margin-bottom:0.45rem; text-align:right;">${escapeHTML(q)}</div>`;

    const lower = q.toLowerCase();
    let reply = '';
    let action = '';

    if (/pottery|blue pottery|vase|ceramic|cobalt/.test(lower)) {
      reply = 'Jaipur Blue Pottery is hand-thrown quartz-stone, glazed in cobalt. Every piece is field-verified. I can take you straight to the collection.';
      action = '<a class="assistant-link" href="products.html?category=Blue%20Pottery">Browse Blue Pottery →</a>';
    } else if (/madhubani|painting|art|folk|canvas/.test(lower)) {
      reply = 'Madhubani paintings from Mithila use natural mineral pigments on handmade paper — each carries a heritage story from the artisan.';
      action = '<a class="assistant-link" href="products.html?category=Madhubani%20Paintings">Explore Madhubani →</a>';
    } else if (/saree|silk|banarasi|shawl|fabric|textile/.test(lower)) {
      reply = 'Our handloom collection includes Banarasi silk sarees, Kashmiri Pashmina shawls and Ikat cotton — all woven by verified artisan groups.';
      action = '<a class="assistant-link" href="products.html?search=silk">See Handloom Crafts →</a>';
    } else if (/gift|hamper|diwali|festive/.test(lower)) {
      reply = ' Gift hampers combine crafts from multiple artisan clusters. Use gift card DIWALI1000 at checkout for an extra saving.';
      action = '<a class="assistant-link" href="products.html?category=Artisan%20Gifts">Shop Gift Hampers →</a>';
    } else if (/order|book|buy|cart|checkout|purchase/.test(lower)) {
      reply = 'Easy! Add a craft to your Cart → open Checkout → pick UPI, Card or Cash on Delivery → place the order. You can track it any time in your Orders tab.';
      action = '<a class="assistant-link" href="products.html">Start Shopping →</a>';
    } else if (/coupon|discount|offer|promo|code/.test(lower)) {
      reply = 'Live offers: UTSAV15 (15% off up to ₹600 on ₹1,500+) and HERITAGE10 (10% off up to ₹400 on ₹999+). Gift card DIWALI1000 also works at checkout.';
      action = '<a class="assistant-link" href="cart.html">Apply at Checkout →</a>';
    } else if (/ship|delivery|eta|pincode|track/.test(lower)) {
      reply = 'Insured delivery is FREE above ₹1,999 (₹150 below). Enter your PIN on any product page for an estimated arrival date.';
      action = '<a class="assistant-link" href="dashboard.html">Track Your Order →</a>';
    } else if (/cancel|refund/.test(lower)) {
      reply = 'You can cancel an order before the seller processes it, from your Orders tab.';
      action = '<a class="assistant-link" href="dashboard.html">Manage Orders →</a>';
    } else if (/seller|verification|kyc|field|gi|authentic/.test(lower)) {
      reply = 'Every seller completes Admin-verified KYC before listing. Each craft carries an authenticity code — that is our authenticity promise.';
      action = '<a class="assistant-link" href="index.html#browse-states">See Verified States →</a>';
    } else if (/login|register|account|role/.test(lower)) {
      reply = 'One login for everyone: Buyers shop, Sellers list crafts, and Admin / Support / Field Officers / FinOps run operations from their own portals.';
      action = '<a class="assistant-link" href="login.html">Sign In →</a>';
    } else {
      reply = "I can help with crafts, ordering, coupons, shipping and seller verification. Try asking 'suggest a gift under ₹2,000' or 'how do I track my order'.";
      action = '<a class="assistant-link" href="products.html">Browse All Crafts →</a>';
    }

    msgBox.innerHTML += `<div class="chat-msg support_agent" style="max-width:100%; margin-bottom:0.45rem;">${escapeHTML(reply)}<div style="margin-top:0.35rem;">${action}</div></div>`;
    msgBox.scrollTop = msgBox.scrollHeight;
    document.getElementById('assistantInput').value = '';
  });
}

function openDisplayNameModal() {
  const user = getStoredUser();
  if (!user) return;
  document.querySelectorAll('.name-modal').forEach((n) => n.remove());
  const modal = document.createElement('div');
  modal.className = 'modal-backdrop name-modal';
  modal.innerHTML = `
    <div class="modal-card modal-sm">
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:0.8rem;">
        <h2>✏️ Your Display Name</h2>
        <button type="button" class="btn btn-outline btn-sm" data-close>✕</button>
      </div>
      <p style="font-size:0.86rem; color:var(--muted); margin-bottom:0.9rem;">
        Signed in as <strong>${escapeHTML(user.role.replace('_', ' '))}</strong>. Set the name shown across your portal.
      </p>
      <form id="displayNameForm">
        <div class="form-group" style="margin-bottom:1rem;">
          <label for="displayNameInput">Name</label>
          <input id="displayNameInput" class="form-control" value="${escapeHTML(user.name || '')}" minlength="2" maxlength="60" required />
        </div>
        <button type="submit" class="btn btn-primary" style="width:100%;">Save Name</button>
      </form>
    </div>
  `;
  document.body.appendChild(modal);
  const close = () => modal.remove();
  modal.querySelector('[data-close]').addEventListener('click', close);
  modal.addEventListener('click', (e) => { if (e.target === modal) close(); });
  modal.querySelector('#displayNameForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = document.getElementById('displayNameInput').value.trim();
    try {
      const res = await apiRequest('/users/display-name', { method: 'PUT', body: JSON.stringify({ name }) });
      localStorage.setItem(USER_KEY, JSON.stringify(res.user));
      showToast('✅ ' + res.message);
      close();
      initSharedLayout();
    } catch (err) {
      showToast('❌ ' + err.message);
    }
  });
}

async function openNotificationsModal() {
  try {
    const data = await apiRequest('/users/notifications');
    await apiRequest('/users/notifications/read-all', { method: 'PUT' });
    const list = data.notifications || [];

    const modal = document.createElement('div');
    modal.className = 'modal-backdrop';
    modal.innerHTML = `
      <div class="modal-card" style="max-width:480px;">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:1rem;">
          <h3>🔔 Notifications</h3>
          <button type="button" class="btn btn-outline btn-sm" id="closeNotifBtn">✕</button>
        </div>
        ${list.length === 0
        ? '<p style="color:var(--muted);">No notifications yet.</p>'
        : list
          .map(
            (n) => `
                <div style="padding:0.75rem; border:1px solid var(--border); border-radius:8px; margin-bottom:0.6rem; background:var(--cream);">
                  <strong style="color:var(--maroon);">${escapeHTML(n.title)}</strong>
                  <p style="font-size:0.86rem; margin-top:0.2rem;">${escapeHTML(n.message)}</p>
                  <small style="color:var(--muted);">${new Date(n.created_at).toLocaleString('en-IN')}</small>
                </div>
              `
          )
          .join('')
      }
      </div>
    `;
    document.body.appendChild(modal);
    document.getElementById('closeNotifBtn').onclick = () => modal.remove();
  } catch (err) {
    showToast('❌ ' + err.message);
  }
}

function initSharedLayout() {
  const user = getStoredUser();
  const token = getAuthToken();
  applyThemePreference(user?.theme_pref);

  // Staff & sellers get bounced off every storefront page (home, products,
  // product details, cart, checkout, wishlist, ...).
  const STOREFRONT_PAGES = [
    'index.html',
    'products.html',
    'product-details.html',
    'cart.html',
    'checkout.html',
    'wishlist.html'
  ];
  const currentPage = window.location.pathname.split('/').pop() || 'index.html';
  if (token && user && isStaffRole(user) && STOREFRONT_PAGES.includes(currentPage)) {
    showToast('🔒 This area is for shoppers. Opening your dashboard…');
    window.location.replace(ROLE_PORTALS[user.role]?.url || 'admin.html');
    return;
  }

  // Mobile menu toggle
  const navToggle = document.getElementById('navToggle');
  const navLinks = document.getElementById('navLinks');
  if (navToggle && navLinks) {
    navToggle.addEventListener('click', () => navLinks.classList.toggle('open'));
  }

  // Dynamically build role-accurate navigation links.
  // Staff & sellers only ever see their own Dashboard — no storefront browsing.
  if (navLinks) {
    const currentPage = window.location.pathname.split('/').pop() || 'index.html';
    const staffOnly = token && user && isStaffRole(user);

    const links = staffOnly
      ? [{ href: ROLE_PORTALS[user.role].url, label: ROLE_PORTALS[user.role].label }]
      : [
        { href: 'index.html', label: 'Home' },
        { href: 'products.html', label: 'Products' },
        { href: 'states.html', label: 'States' },
        { href: 'wishlist.html', label: 'Wishlist' }
      ];

    if (!staffOnly && token && user && ROLE_PORTALS[user.role]) {
      links.push({ href: ROLE_PORTALS[user.role].url, label: ROLE_PORTALS[user.role].label });
    }

    navLinks.innerHTML = links
      .map(
        (l) => `<li><a href="${l.href}" class="${currentPage === l.href ? 'active' : ''}">${l.label}</a></li>`
      )
      .join('');

    // Smooth-scroll when the "States" anchor is clicked from any page.
    navLinks.querySelectorAll('a[href*="#"]').forEach((a) => {
      a.addEventListener('click', (e) => {
        const [path, hash] = a.getAttribute('href').split('#');
        if (hash && (!path || path === currentPage)) {
          const target = document.getElementById(hash);
          if (target) {
            e.preventDefault();
            const navbar = document.querySelector('.navbar');
const navbarHeight = navbar?.getBoundingClientRect().height || 0;

const targetPosition =
  window.scrollY +
  target.getBoundingClientRect().top -
  navbarHeight -
  16;

window.scrollTo({
  top: Math.max(0, targetPosition),
  behavior: 'smooth'
});

history.replaceState(null, '', `#${hash}`);
          }
        }
      });
    });
  }

  // Modern compact search bar in the navbar (storefront pages only).
  const navContainer = document.querySelector('.nav-container');
  if (navContainer && !navContainer.querySelector('.nav-search')) {
    const staffHere = token && user && isStaffRole(user);
    if (!staffHere) {
      const searchForm = document.createElement('form');
      searchForm.className = 'nav-search';
      searchForm.innerHTML = `

  <input
    type="search"
    id="navSearchInput"
    placeholder="Search Indian handicrafts, artisans, states..."
    aria-label="Search handicrafts"
    autocomplete="off"
  />

  <button type="submit" class="nav-search-submit" aria-label="Search">
    <svg viewBox="0 0 24 24" width="19" height="19"
      fill="none" stroke="currentColor" stroke-width="2">
      <circle cx="11" cy="11" r="7"></circle>
      <path d="m16 16 4 4"></path>
    </svg>
  </button>
`;
      const searchInput = searchForm.querySelector('#navSearchInput');
      searchForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const q = searchInput.value.trim();
        hideSearchSuggestions();
        window.location.href = q ? `products.html?search=${encodeURIComponent(q)}` : 'products.html';
      });

      // Live autocomplete: matching product names and states.
      const box = document.createElement('div');
      box.className = 'nav-search-suggestions hidden';
      searchForm.appendChild(box);
      let searchTimer = null;
      searchInput.addEventListener('input', () => {
        clearTimeout(searchTimer);
        const q = searchInput.value.trim();
        if (q.length < 1) { hideSearchSuggestions(); return; }
        searchTimer = setTimeout(async () => {
          try {
            const [pdata, sdata] = await Promise.all([
              apiRequest(`/products?search=${encodeURIComponent(q)}`),
              apiRequest('/products/states-list')
            ]);
            const products = (pdata.products || []).slice(0, 5);
            const states = (sdata.states || []).filter((s) => s.toLowerCase().includes(q.toLowerCase())).slice(0, 4);
            let html = '';
            if (states.length) {
              html += '<div class="nav-sugg-group"><strong>States</strong>' +
                states.map((s) => `<button type="button" class="nav-sugg-item" data-state="${escapeHTML(s)}">📍 ${escapeHTML(s)}</button>`).join('') +
                '</div>';
            }
            if (products.length) {
              html += '<div class="nav-sugg-group"><strong>Products</strong>' +
                products.map((p) => `<button type="button" class="nav-sugg-item" data-product="${p.id}">🪔 ${escapeHTML(p.name)} — ${formatINR(p.price)}</button>`).join('') +
                '</div>';
            }
            if (!html) html = '<div class="nav-sugg-empty">No matches found</div>';
            box.innerHTML = html;
            box.classList.remove('hidden');
            box.querySelectorAll('.nav-sugg-item').forEach((btn) => {
              btn.addEventListener('click', () => {
                hideSearchSuggestions();
                if (btn.dataset.state) window.location.href = `products.html?state=${encodeURIComponent(btn.dataset.state)}`;
                else window.location.href = `product-details.html?id=${btn.dataset.product}`;
              });
            });
          } catch { hideSearchSuggestions(); }
        }, 220);
      });
      document.addEventListener('click', (e) => {
        if (!searchForm.contains(e.target)) hideSearchSuggestions();
      });

      const actions = navContainer.querySelector('.nav-actions');
      if (actions) navContainer.insertBefore(searchForm, actions);
    }
  }

  // Right-side auth actions: NO 🙏 emoji; show clean avatar icon + name + Logout
  const navAuthArea = document.getElementById('navAuthArea');
  const navActions = document.querySelector('.nav-actions');

  if (navActions) {
    // Ensure Cart pill is only shown to Guests (redirects to login) or Buyers; hide for internal staff/sellers
    const cartPill = navActions.querySelector('.cart-pill');
    if (cartPill) {
      if (token && user && user.role !== 'buyer') {
        cartPill.classList.add('hidden');
      } else {
        cartPill.addEventListener('click', (e) => {
          if (!getAuthToken()) {
            e.preventDefault();
            showToast('🔐 Sign in as a Buyer to access your Cart.');
            setTimeout(() => (window.location.href = 'login.html?redirect=cart.html'), 500);
          }
        });
      }
    }
  }

  if (navAuthArea) {
    if (token && user) {
      const avatarIcon = AVATAR_ICONS[user.avatar_key] || '🪷';
      navAuthArea.innerHTML = `
        <button id="notifBellBtn" type="button" class="icon-pill" title="Notifications">🔔</button>
        <button type="button" class="user-chip" id="userChipBtn" title="Click to change your display name">
          <span class="avatar-dot">${avatarIcon}</span>
          <span>${escapeHTML(user.name.split(' ')[0])}</span>
        </button>
        <button id="logoutBtn" type="button" class="btn btn-outline btn-sm">Logout</button>
      `;
      document.getElementById('logoutBtn').addEventListener('click', logoutUser);
      document.getElementById('notifBellBtn').addEventListener('click', openNotificationsModal);
      document.getElementById('userChipBtn').addEventListener('click', openDisplayNameModal);
    } else {
      navAuthArea.innerHTML = `<a href="login.html" class="btn btn-secondary btn-sm">Login<span class="hide-sm"> / Register</span></a>`;
    }
  }

  refreshCartBadge();
  loadGlobalAnnouncementBanner();
  initAssistantWidget();
  initBackToTop();
  renderBottomNav();
  placePasswordButton();
}

/* ----- Bottom Role-Based Navigation Bar ----- */
function renderBottomNav() {
  if (document.getElementById('bottomNavBar')) return;
  const user = getStoredUser();
  const role = user ? user.role : 'guest';

  const navs = {
    guest: [
      { href: 'index.html', label: 'Home', icon: '🏠' },
      { href: 'products.html', label: 'Products', icon: '🏺' },
      { href: 'cart.html', label: 'Cart', icon: '🛒' },
      { href: 'wishlist.html', label: 'Wishlist', icon: '❤️' },
      { href: 'login.html', label: 'Login', icon: '🔑' }
    ],
    buyer: [
      { href: 'index.html', label: 'Home', icon: '🏠' },
      { href: 'products.html', label: 'Products', icon: '🏺' },
      { href: 'cart.html', label: 'Cart', icon: '🛒' },
      { href: 'dashboard.html', label: 'Dashboard', icon: '👤' }
    ],
    seller: [
      { href: 'index.html', label: 'Home', icon: '🏠' },
      { href: 'products.html', label: 'Products', icon: '🏺' },
      { href: 'seller.html', label: 'Portal', icon: '🎨' },
      { href: 'dashboard.html', label: 'Dashboard', icon: '📦' }
    ],
    field_officer: [
      { href: 'field-officer.html', label: 'Dashboard', icon: '🛰️' },
      { href: 'products.html', label: 'Products', icon: '🏺' },
      { href: 'index.html', label: 'Home', icon: '🏠' },
      { href: 'login.html', label: 'Logout', icon: '🚪' }
    ],
    admin: [
      { href: 'admin.html', label: 'Admin', icon: '👑' },
      { href: 'products.html', label: 'Products', icon: '🏺' },
      { href: 'index.html', label: 'Home', icon: '🏠' },
      { href: 'login.html', label: 'Logout', icon: '🚪' }
    ],
    support: [
      { href: 'support.html', label: 'Support', icon: '💬' },
      { href: 'products.html', label: 'Products', icon: '🏺' },
      { href: 'index.html', label: 'Home', icon: '🏠' },
      { href: 'login.html', label: 'Logout', icon: '🚪' }
    ],
    finops: [
      { href: 'finops.html', label: 'FinOps', icon: '💰' },
      { href: 'products.html', label: 'Products', icon: '🏺' },
      { href: 'index.html', label: 'Home', icon: '🏠' },
      { href: 'login.html', label: 'Logout', icon: '🚪' }
    ]
  };

  if (STAFF_NAVS[role]) return renderStaffNav(STAFF_NAVS[role]);
  const items = navs[role] || navs.guest;
  const bar = document.createElement('nav');
  bar.id = 'bottomNavBar';
  bar.className = 'bottom-nav';
  bar.innerHTML = items
    .map(
      (n) => `
      <a href="${n.href}" class="bottom-nav-item ${window.location.pathname.endsWith(n.href) ? 'active' : ''}">
        <span class="bottom-nav-icon">${n.icon}</span>
        <span class="bottom-nav-label">${n.label}</span>
      </a>
    `
    )
    .join('');
  document.body.appendChild(bar);
}

/**
 * Builds a horizontally animated progress line.
 * @param {string[]} steps  Step labels, in order.
 * @param {number} current  Index of the current step (0-based).
 * @param {string} [cls]    Optional extra class on the root.
 */
function buildHStepsHTML(steps, current, cls = '') {
  const pct = steps.length > 1 ? (current / (steps.length - 1)) * 100 : 0;
  const dots = steps
    .map((label, idx) => {
      const state = idx < current ? 'done' : idx === current ? 'active' : '';
      return `<div class="hstep ${state}"><span class="hstep-dot"></span>${escapeHTML(label)}</div>`;
    })
    .join('');

  return `
    <div class="hsteps ${cls}">
      <div class="hsteps-track"><div class="hsteps-fill" style="--p:${pct}%;"></div></div>
      <div class="hsteps-steps">${dots}</div>
    </div>
  `;
}

/**
 * Kick off the fill animation on a freshly rendered progress line.
 * Runs on the next frame so the browser registers the 0% start width.
 */
function animateHSteps(root = document) {
  requestAnimationFrame(() => {
    (root || document)
      .querySelectorAll('.hsteps-fill:not(.is-anim)')
      .forEach((el) => el.classList.add('is-anim'));
  });
}

/** Colour class for a status dot (green / amber / red / blue / teal / grey). */
function statusDotClass(status) {
  const s = String(status || '').toLowerCase().replace(/[^a-z_]/g, '');
  if (['completed', 'audit_completed', 'completed_successfully', 'cleared', 'approved', 'verified', 'resolved', 'paid', 'active', 'delivered', 'delivered_successfully', 'accepted', 'low'].includes(s)) {
    return s === 'low' ? 'dot-teal' : 'dot-green';
  }
  if (['pending', 'in_review', 'in_progress', 'processing', 'new', 'open', 'medium', 'queued', 'ordered', 'dispatched', 'raised', 'submitted', 'escalated', 'requested'].includes(s)) {
    return ['new', 'open', 'queued', 'submitted', 'raised', 'dispatched', 'ordered'].includes(s) ? 'dot-blue' : 'dot-amber';
  }
  if (['rejected', 'cancelled', 'canceled', 'high', 'critical', 'fraud', 'blocked', 'failed', 'urgent', 'returned', 'refunded'].includes(s)) {
    return 'dot-red';
  }
  if (['closed', 'archived', 'resolved_closed'].includes(s)) return 'dot-teal';
  if (['low_risk', 'minor', 'info'].includes(s)) return 'dot-teal';
  return 'dot';
}

/** A compact chip that pairs a coloured dot with a label. */
function statusChip(status, text) {
  return `<span class="status-chip"><span class="dot ${statusDotClass(status)}"></span>${escapeHTML(text || status)}</span>`;
}

/**
 * Lightweight animated confirmation popover (replaces window.confirm()).
 * @param {string} title
 * @param {string} message
 * @param {string} confirmLabel
 * @param {Function} onConfirm
 */
function openConfirmPop(title, message, confirmLabel, onConfirm) {
  document.querySelectorAll('.confirm-pop-backdrop').forEach((n) => n.remove());

  const back = document.createElement('div');
  back.className = 'modal-backdrop confirm-pop-backdrop';
  back.innerHTML = `
    <div class="modal-card modal-sm confirm-pop">
      <h3 style="margin-bottom:0.5rem;">${escapeHTML(title)}</h3>
      <p style="font-size:0.9rem; color:var(--muted); margin-bottom:1.1rem;">${escapeHTML(message)}</p>
      <div style="display:flex; gap:0.6rem; justify-content:flex-end;">
        <button type="button" class="btn btn-outline btn-sm" data-act="no">Keep it</button>
        <button type="button" class="btn btn-primary btn-sm" data-act="yes">${escapeHTML(confirmLabel)}</button>
      </div>
    </div>
  `;
  document.body.appendChild(back);

  const close = () => back.remove();
  back.querySelector('[data-act="no"]').addEventListener('click', close);
  back.addEventListener('click', (e) => {
    if (e.target === back) close();
  });
  back.querySelector('[data-act="yes"]').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = 'Working…';
    try {
      await onConfirm();
    } finally {
      close();
    }
  });
}

/** Global "↑ Back to Top" button (present in shared footers). */
function initBackToTop() {
  const btn = document.getElementById('backToTopBtn');
  if (!btn || btn.dataset.bound) return;
  btn.dataset.bound = '1';
  btn.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
}

document.addEventListener('DOMContentLoaded', initSharedLayout);

function openPasswordModal() {
  const back = document.createElement('div');
  back.className = 'modal-backdrop';
  back.innerHTML = `
    <form class="modal-card modal-sm">
      <h3>Change Password</h3>
      <div class="form-group"><label>Current password</label><input name="current" type="password" class="form-control" autocomplete="current-password" required /></div>
      <div class="form-group"><label>New password (8+ characters)</label><input name="next" type="password" class="form-control" autocomplete="new-password" minlength="8" required /></div>
      <div class="modal-actions">
        <button type="button" class="btn btn-outline btn-sm" data-close>Cancel</button>
        <button type="submit" class="btn btn-primary btn-sm">Save</button>
      </div>
    </form>`;
  document.body.appendChild(back);
  back.querySelector('[data-close]').addEventListener('click', () => back.remove());
  back.querySelector('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const res = await apiRequest('/users/password', {
        method: 'PUT',
        body: JSON.stringify({ currentPassword: e.target.current.value, newPassword: e.target.next.value })
      });
      back.remove();
      showToast('🔑 ' + res.message);
    } catch (err) {
      showToast('❌ ' + err.message);
    }
  });
}

const VERIFIED_TICK = '<span class="verified-tick" title="Verified seller" aria-label="Verified seller">✓</span>';

// Bottom-bar buttons for staff: [tab id, label, icon]
const STAFF_NAVS = {
  seller: ['seller.html', [['sCatalogTab', 'Listings', '🧺'], ['sOrdersTab', 'Orders', '📦'],
    ['sPaymentsTab', 'Payments', '💰'], ['sKycTab', 'KYC', '🪪'], ['sSupportTab', 'Support', '💬']]],
  admin: ['admin.html', [['admKycTab', 'KYC', '🪪'], ['admBannersTab', 'Banners', '🖼️'], ['admStatesTab', 'States', '🗺️'],
    ['admPromosTab', 'Promos', '🏷️'], ['admDisputesTab', 'Disputes', '⚖️'], ['admAuditTab', 'Audit', '📜']]],
  finops: ['finops.html', [['finFraudTab', 'Fraud', '🚨'], ['finAmlTab', 'AML', '🛡️'], ['finPayoutTab', 'Payouts', '💸'], ['finTelTab', 'Logs', '📜'], ['finTxnTab', 'Txns', '💳']]],
  support: ['support.html', [['top', 'Tickets', '🎫'], ['supSearch', 'Search', '🔍'], ['alerts', 'Alerts', '🔔']]]
};

function renderStaffNav([page, items]) {
  const onPortal = window.location.pathname.endsWith(page);
  const bar = document.createElement('nav');
  bar.id = 'bottomNavBar';
  bar.className = 'bottom-nav';
  bar.innerHTML = items.map(([id, label, icon]) => `
    <a href="${page}#${id}" class="bottom-nav-item" data-go="${id}">
      <span class="bottom-nav-icon">${icon}</span><span class="bottom-nav-label">${label}</span>
    </a>`).join('');
  document.body.appendChild(bar);
  if (onPortal) document.body.classList.add('staff-portal');

  const mark = (id) => bar.querySelectorAll('[data-go]').forEach((a) => a.classList.toggle('active', a.dataset.go === id));
  const open = (id) => {
    mark(id);
    if (id === 'alerts') return openNotificationsModal();
    if (id === 'top') return window.scrollTo({ top: 0, behavior: 'smooth' });
    if (id === 'supSearch') return document.getElementById(id)?.focus();
    document.querySelector(`.portal-tab[data-tab="${id}"]`)?.click();
    document.getElementById(id)?.scrollIntoView({ block: 'nearest' });
  };
  if (!onPortal) return;
  bar.addEventListener('click', (e) => {
    const link = e.target.closest('[data-go]');
    if (!link) return;
    e.preventDefault();
    open(link.dataset.go);
  });
  document.querySelectorAll('.portal-tab').forEach((t) => t.addEventListener('click', () => mark(t.dataset.tab)));
  mark(items[0][0]);
  if (window.location.hash) setTimeout(() => open(window.location.hash.slice(1)), 400);
}

// Change Password lives in the Profile tab (or at the end of a staff portal), not in the navbar
function placePasswordButton() {
  if (!getAuthToken() || document.getElementById('passwordCard')) return;
  const isPortal = /(seller|admin|support|finops)\.html$/.test(window.location.pathname);
  const host = document.getElementById('profileTab') || (isPortal ? document.querySelector('main') : null);
  if (!host) return;
  host.insertAdjacentHTML('beforeend', `
    <div id="passwordCard" class="card-panel" style="margin-top:1.2rem;">
      <h3 style="margin-bottom:0.6rem;">Account Security</h3>
      <button type="button" class="btn btn-outline btn-sm">🔑 Change Password</button>
    </div>`);
  host.querySelector('#passwordCard button').addEventListener('click', openPasswordModal);
}

// Shrinks large photos before upload so pages load faster
async function shrinkImage(file, max = 1200) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((done) => canvas.toBlob(done, 'image/webp', 0.82));
    if (!blob || blob.size >= file.size) return file;
    const ext = blob.type === 'image/webp' ? '.webp' : '.png';
    return new File([blob], file.name.replace(/\.\w+$/, '') + ext, { type: blob.type });
  } catch {
    return file;
  }
}

// Set to false to remove the Project link from every page
const SHOW_PROJECT_PAGE = true;

document.addEventListener('DOMContentLoaded', async () => {
  const bottom = document.querySelector('footer .footer-legal');
  if (SHOW_PROJECT_PAGE && bottom) bottom.insertAdjacentHTML('beforeend', '<a href="project.html">📘 Project</a>');
  try {
    const { percent } = await apiRequest('/sale');
    if (percent > 0) document.body.insertAdjacentHTML('afterbegin',
      `<div class="top-strip">🎉 ${Number(percent)}% OFF on all products, live now!</div>`);
  } catch { /* no strip if the sale can't be read */ }
});

// Languages offered by Google Translate (Kashmiri is not available there)
const SITE_LANGUAGES = [['en', 'English'], ['as', 'অসমীয়া'], ['bn', 'বাংলা'], ['brx', 'बड़ो'], ['doi', 'डोगरी'], ['gu', 'ગુજરાતી'],
  ['hi', 'हिन्दी'], ['kn', 'ಕನ್ನಡ'], ['gom', 'कोंकणी'], ['mai', 'मैथिली'], ['ml', 'മലയാളം'], ['mni-Mtei', 'ꯃꯤꯇꯩꯂꯣꯟ'], ['mr', 'मराठी'],
  ['ne', 'नेपाली'], ['or', 'ଓଡ଼ିଆ'], ['pa', 'ਪੰਜਾਬੀ'], ['sa', 'संस्कृतम्'], ['sat', 'ᱥᱟᱱᱛᱟᱲᱤ'], ['sd', 'سنڌي'], ['ta', 'தமிழ்'], ['te', 'తెలుగు'], ['ur', 'اردو']];

function setSiteLanguage(code) {
  localStorage.setItem('siteLang', code);
  const value = code === 'en' ? ';max-age=0' : '';
  document.cookie = `googtrans=/en/${code};path=/${value}`;
  window.location.reload();
}

document.addEventListener('DOMContentLoaded', () => {
  const current = localStorage.getItem('siteLang') || 'en';
  const host = document.querySelector('footer .footer-legal') || document.querySelector('footer') || document.querySelector('main');
  if (!host) return;
  host.insertAdjacentHTML('beforeend', `<select id="langSelect" class="lang-select notranslate" translate="no" aria-label="Language">
    ${SITE_LANGUAGES.map(([code, name]) => `<option value="${code}" ${code === current ? 'selected' : ''}>🌐 ${name}</option>`).join('')}</select>`);
  document.getElementById('langSelect').addEventListener('change', (e) => setSiteLanguage(e.target.value));
  document.querySelectorAll('.logo').forEach((el) => el.classList.add('notranslate'));
  if (current === 'en') return;
  document.cookie = `googtrans=/en/${current};path=/`;
  document.body.insertAdjacentHTML('beforeend', '<div id="gtBox" hidden></div>');
  window.initSiteTranslate = () => new google.translate.TranslateElement({ pageLanguage: 'en', autoDisplay: false }, 'gtBox');
  const script = document.createElement('script');
  script.src = 'https://translate.google.com/translate_a/element.js?cb=initSiteTranslate';
  document.body.appendChild(script);
});

// Footer extras: clickable email, social "coming soon", and real products under Popular Crafts
document.addEventListener('DOMContentLoaded', async () => {
  const footer = document.querySelector('footer');
  if (!footer) return;
  footer.querySelectorAll('.contact-line').forEach((line) => {
    const email = line.textContent.match(/[\w.+-]+@[\w-]+\.\w+/)?.[0];
    if (email && !line.querySelector('a')) {
      line.innerHTML = line.innerHTML.replace(email, `<a href="mailto:${email}">${email}</a>`);
    }
  });
  footer.querySelectorAll('.social-icons a').forEach((icon) => icon.addEventListener('click', (e) => {
    e.preventDefault();
    showToast(`${icon.getAttribute('aria-label')} page coming soon!`);
  }));
  const heading = [...footer.querySelectorAll('h3, h4')].find((h) => h.textContent.trim() === 'Popular Crafts');
  const list = heading?.parentElement.querySelector('ul');
  if (!list) return;
  try {
    const { products } = await apiRequest('/products');
    if (products.length) {
      list.innerHTML = products.slice(0, 5)
        .map((p) => `<li><a href="product-details.html?id=${p.id}">${escapeHTML(p.name)}</a></li>`).join('');
    }
  } catch { /* keep the built-in list */ }
});
