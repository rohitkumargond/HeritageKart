// ============================================================================
// Home Page Script (frontend/js/home.js)
// Handles Home Search Bar redirection, continuous All-Products feed with
// Load More, Browse by State, newsletter signup and back-to-top button.
// ============================================================================

const HOME_PAGE_SIZE = 12;
// let homeAllProducts = [];
// let homeShownCount = 0;

let homeAllProducts = [];
let homeFilteredProducts = [];
let homeShownCount = 0;

const HOME_CATEGORY_GROUPS = {
  'Textiles': ['Textiles', 'Handloom Fabrics', 'Banarasi Sarees', 'Kashmiri Shawls', 'Pashmina Shawls'],
  'Paintings': ['Paintings', 'Art', 'Madhubani Paintings'],
  'Pottery': ['Pottery', 'Blue Pottery'],
  'Jewellery': ['Jewellery', 'Tribal Jewellery'],
  'Home Decor': ['Home Decor', 'Decor'],
  'Utensils': ['Utensils']
};

document.addEventListener('DOMContentLoaded', () => {
  // Staff & sellers are redirected to their own dashboard.
  if (!requireStorefrontAccess()) return;

  const searchForm = document.getElementById('homeSearchForm');
  if (searchForm) {
    searchForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const query = document.getElementById('homeSearchInput').value.trim();
      window.location.href = query
        ? `products.html?search=${encodeURIComponent(query)}`
        : 'products.html';
    });
  }

  loadAllHomeProducts();
  document.getElementById('loadMoreBtn')?.addEventListener('click', appendHomeProducts);
  loadStatesDirectory();
  initNewsletter();
  loadAdminSlider();
  initHomeCategoryTabs();

  loadHomeAnnouncements();
});

// ----- Featured Collections: big modern ecommerce banner carousel -----
// Admin-managed banners from /api/products/banners. Auto-rotates with dots and
// loops back to the first slide infinitely. Falls back to top products.

let promoSlides = [];
let promoIndex = 0;
let promoTimer = null;


async function loadAdminSlider() {
  const stage = document.getElementById('promoStage');
  const dots = document.getElementById('promoDots');

  if (!stage) return;

  try {
    stage.innerHTML = `
      <div class="promo-loading">
        <span class="promo-loader"></span>
        Loading handcrafted collections...
      </div>
    `;

    const data = await apiRequest('/products/banners');

    // Only banners enabled by Admin are displayed.
    // Only what the Admin chose, plus new products if the Admin switched that on
    const [{ products = [] }, { on }] = await Promise.all([apiRequest('/products'), apiRequest('/banner-auto')]);
    const slide = (p) => ({
      badge: '✦ HANDCRAFTED IN INDIA', title: p.name, subtitle: `${p.category} • ${p.state}`,
      price_text: `From ${formatINR(p.price)}`, image: p.image,
      link: `product-details.html?id=${p.id}`, theme: 'maroon'
    });
    const shown = new Set();
    const banners = [];
    for (const b of data.banners || []) {
      const match = /^product-details\.html\?id=(\d+)$/.exec(b.link || '');
      if (match) {
        const p = products.find((x) => x.id === Number(match[1]));
        if (!p) continue; // product was removed
        shown.add(p.id);
        banners.push({ ...b, image: p.image, price_text: `From ${formatINR(p.price)}` });
      } else if (b.title && b.image) {
        banners.push(b);
      }
    }
    if (on) {
      products.filter((p) => !shown.has(p.id)).sort((a, b) => b.id - a.id).slice(0, 3)
        .forEach((p) => banners.unshift(slide(p)));
    }
    if (banners.length) {
      renderPromoBanners(banners.slice(0, 8));
    } else {
      stage.innerHTML = `
        <div class="promo-empty">
          <h3>Discover India's Heritage</h3>
          <p>Beautiful handcrafted treasures are waiting for you.</p>
          <a href="products.html" class="promo-cta">Explore Products →</a>
        </div>`;
      if (dots) dots.innerHTML = '';
    }
  } catch (error) {
    console.error('Homepage banner loading failed:', error);

    stage.innerHTML = `
      <div class="promo-empty">
        <h3>Discover India's Heritage</h3>
        <p>Explore authentic Indian handicrafts.</p>
        <a href="products.html" class="promo-cta">Shop Now →</a>
      </div>
    `;
  }
}



function renderPromoBanners(banners) {
  const stage = document.getElementById('promoStage');
  const dots = document.getElementById('promoDots');

  if (!stage || !banners || !banners.length) return;

  promoSlides = banners;
  promoIndex = 0;

  stage.innerHTML = banners.map((b, i) => {
    const imageUrl = String(b.image || '').trim();

    return `
      <a
        class="promo-slide theme-${escapeHTML(b.theme || 'maroon')} ${i === 0 ? 'active' : ''}"
        href="${escapeHTML(b.link || 'products.html')}"
      >
        <div class="promo-slide-copy">
          <span class="promo-badge">
            ${escapeHTML(b.badge || '✦ FEATURED')}
          </span>

          <h3>${escapeHTML(b.title || 'Discover Indian Heritage')}</h3>

          ${b.subtitle ? `
            <p>${escapeHTML(b.subtitle)}</p>
          ` : ''}

          ${b.price_text ? `
            <span class="promo-price">${escapeHTML(b.price_text)}</span>
          ` : ''}

          <span class="promo-cta">
            Shop Now <span>→</span>
          </span>
        </div>

        <div class="promo-slide-media">
          <img
  src="${escapeHTML(resolveImageUrl(b.image))}"
  alt="${escapeHTML(b.title || 'HeritageKart collection')}"
  onerror="this.onerror=null;this.src=resolveImageUrl('/images/home-decor.svg');"
/>
        </div>
      </a>
    `;
  }).join('');

  if (dots) {
    dots.innerHTML = banners.map((_, i) => `
      <button
        type="button"
        class="promo-dot ${i === 0 ? 'active' : ''}"
        data-i="${i}"
        aria-label="Go to banner ${i + 1}"
      ></button>
    `).join('');

    dots.querySelectorAll('.promo-dot').forEach(dot => {
      dot.addEventListener('click', () => {
        promoIndex = Number(dot.dataset.i);
        showPromoSlide();
        restartPromoTimer();
      });
    });
  }

  startPromoTimer();
}


function showPromoSlide() {
  const slides = document.querySelectorAll('.promo-slide');
  const dots = document.querySelectorAll('.promo-dot');
  if (!slides.length) return;
  promoIndex = promoIndex % slides.length;
  slides.forEach((s, i) => s.classList.toggle('active', i === promoIndex));
  dots.forEach((d, i) => d.classList.toggle('active', i === promoIndex));
}

function startPromoTimer() {
  clearInterval(promoTimer);
  if (promoSlides.length <= 1) return;
  promoTimer = setInterval(() => {
    promoIndex = (promoIndex + 1) % promoSlides.length;
    showPromoSlide();
  }, 4000);
}

function restartPromoTimer() {
  startPromoTimer();
}

// ----- Home Announcements Banner (visible to all shoppers) -----

async function loadHomeAnnouncements() {
  const banner = document.getElementById('homeAnnouncementsBanner');
  if (!banner) return;
  const defaultTitle = '✨ Celebrate Indian Craftsmanship';
  const defaultMsg = 'Use promotional code UTSAV15 for 15% OFF (up to ₹600) or redeem Gift Card DIWALI1000 at checkout.';
  try {
    const data = await apiRequest('/products/announcements');
    const list = data.announcements || [];
    const latest = list[0];
    document.getElementById('announceTitle').textContent = latest?.title || defaultTitle;
    document.getElementById('announceMessage').innerHTML = escapeHTML(latest?.message || defaultMsg);
    banner.classList.remove('hidden');
  } catch {
    document.getElementById('announceTitle').textContent = defaultTitle;
    document.getElementById('announceMessage').innerHTML = escapeHTML(defaultMsg);
    banner.classList.remove('hidden');
  }
}

async function loadAllHomeProducts() {
  const grid = document.getElementById('featuredProductsGrid');
  if (!grid) return;

  try {
    const data = await apiRequest('/products');
    homeAllProducts = data.products || [];
    // 
    homeFilteredProducts = homeAllProducts;

    initGiftBuilder();

    if (homeAllProducts.length === 0) {
      grid.innerHTML = '<p>No verified heritage products available right now.</p>';
      return;
    }

    grid.innerHTML = '';
    homeShownCount = 0;
    appendHomeProducts();
  } catch (error) {
    grid.innerHTML = `
      <div class="alert alert-error">
        Unable to load products (${escapeHTML(error.message)}).
        Ensure the Express backend and MySQL database are running.
      </div>
    `;
  }
}

// function appendHomeProducts() {
//   const grid = document.getElementById('featuredProductsGrid');
//   const loadMoreBtn = document.getElementById('loadMoreBtn');
//   if (!grid) return;

//   const next = homeAllProducts.slice(homeShownCount, homeShownCount + HOME_PAGE_SIZE);
//   if (next.length === 0) return;

//   const wrap = document.createElement('div');
//   wrap.innerHTML = next.map(createProductCardHTML).join('');
//   bindAddToCartButtons(wrap);

//   while (wrap.firstElementChild) {
//     grid.appendChild(wrap.firstElementChild);
//   }

//   homeShownCount += next.length;

//   if (loadMoreBtn) {
//     const hasMore = homeShownCount < homeAllProducts.length;
//     loadMoreBtn.classList.toggle('hidden', !hasMore);
//     if (hasMore) {
//       loadMoreBtn.textContent = `Load More Products (${homeAllProducts.length - homeShownCount} left)`;
//       if (!loadMoreBtn.dataset.bound) {
//         loadMoreBtn.dataset.bound = '1';
//         loadMoreBtn.addEventListener('click', appendHomeProducts);
//       }
//     }
//   }
// }


function appendHomeProducts() {
  const grid = document.getElementById('featuredProductsGrid');
  const loadMoreBtn = document.getElementById('loadMoreBtn');

  if (!grid) return;

  const next = homeFilteredProducts.slice(
    homeShownCount,
    homeShownCount + HOME_PAGE_SIZE
  );

  if (next.length === 0) {
    if (homeShownCount === 0) {
      grid.innerHTML = '<p>No products found in this category.</p>';
    }
    return;
  }

  const wrap = document.createElement('div');
  wrap.innerHTML = next.map(createProductCardHTML).join('');

  bindAddToCartButtons(wrap);

  while (wrap.firstElementChild) {
    grid.appendChild(wrap.firstElementChild);
  }

  homeShownCount += next.length;

  if (loadMoreBtn) {
    const hasMore = homeShownCount < homeFilteredProducts.length;

    loadMoreBtn.classList.toggle('hidden', !hasMore);

    if (hasMore) {
      loadMoreBtn.textContent =
        `Load More Products (${homeFilteredProducts.length - homeShownCount} left)`;
    }
  }
}


// Setup interactive home category tabs.

function initHomeCategoryTabs() {
  const container = document.getElementById('homeCategoryTabs');
  if (!container) return;

  container.addEventListener('click', (event) => {
    const tab = event.target.closest('.craft-category-tab');
    if (!tab) return;

    if (tab.dataset.explore === 'true') {
      window.location.href = 'products.html';
      return;
    }

    const category = tab.dataset.category;

    // Update active tab
    container.querySelectorAll('.craft-category-tab').forEach(button => {
      button.classList.toggle('active', button === tab);
    });

    // Apply category filter
    if (category === 'All') {
      homeFilteredProducts = homeAllProducts;
    } else {
      const matchingNames = HOME_CATEGORY_GROUPS[category] || [category];

      homeFilteredProducts = homeAllProducts.filter(product =>
        matchingNames.some(name =>
          String(product.category || '').toLowerCase() === name.toLowerCase()
        )
      );
    }

    // Reset product pagination
    homeShownCount = 0;

    // Update section heading
    const productsGrid = document.getElementById('featuredProductsGrid');
    const productsSection = productsGrid?.closest('.section');
    const heading = productsSection?.querySelector('.section-header h2');

    if (heading) {
      heading.textContent =
        category === 'All' ? 'Discover Heritage Treasures' : category;
    }

    // Render filtered products
    if (productsGrid) {
      productsGrid.innerHTML = '';
      appendHomeProducts();
    }

    // Update Load More button
    const loadMoreBtn = document.getElementById('loadMoreBtn');
    if (loadMoreBtn) {
      loadMoreBtn.classList.toggle(
        'hidden',
        homeShownCount >= homeFilteredProducts.length
      );
    }

    // Scroll directly to Discover Heritage Treasures
    if (productsSection) {
      const navbar = document.querySelector('.navbar');
      const navbarHeight = navbar?.getBoundingClientRect().height || 0;

      const targetPosition =
        window.scrollY +
        productsSection.getBoundingClientRect().top -
        navbarHeight -
        12;

      window.scrollTo({
        top: Math.max(0, targetPosition),
        behavior: 'smooth'
      });
    }
  });
}

const STATE_DEFAULT_IMAGES = {
  'Assam': '/images/handloom-fabric.svg',
  'Bihar': '/images/madhubani-painting.svg',
  'Chhattisgarh': '/images/tribal-jewellery.svg',
  'Gujarat': '/images/handloom-fabric.svg',
  'Jammu & Kashmir': '/images/kashmiri-shawl.svg',
  'Karnataka': '/images/wooden-toys.svg',
  'Kerala': '/images/home-decor.svg',
  'Madhya Pradesh': '/images/handloom-fabric.svg',
  'Maharashtra': '/images/madhubani-painting.svg',
  'Odisha': '/images/madhubani-painting.svg',
  'Punjab': '/images/handloom-fabric.svg',
  'Rajasthan': '/images/blue-pottery.svg',
  'Tamil Nadu': '/images/home-decor.svg',
  'Telangana': '/images/handloom-fabric.svg',
  'Uttar Pradesh': '/images/banarasi-saree.svg',
  'West Bengal': '/images/handloom-fabric.svg'
};
// ============================================================================
// State-Specific Heritage Craft Logos (All 28 States & 8 Union Territories)
// ============================================================================
const STATE_CRAFT_META = {
  'Andhra Pradesh':   { code: 'AP', craft: 'Kalamkari & Kondapalli', icon: '🦚', bg: '#7A1C1C', accent: '#D4AF37' },
  'Arunachal Pradesh':{ code: 'AR', craft: 'Monpa Bamboo & Carpet',   icon: '🎋', bg: '#1E4D3B', accent: '#E6B84C' },
  'Assam':            { code: 'AS', craft: 'Muga Silk & Jaapi',       icon: '👒', bg: '#235347', accent: '#F2C94C' },
  'Bihar':            { code: 'BR', craft: 'Madhubani & Sikki Art',   icon: '🎨', bg: '#8B1E24', accent: '#F4A261' },
  'Chhattisgarh':     { code: 'CG', craft: 'Bastar Dhokra Metal',     icon: '🦌', bg: '#5C3A21', accent: '#D99B26' },
  'Goa':              { code: 'GA', craft: 'Azulejos & Terracotta',   icon: '🏺', bg: '#1B4965', accent: '#5FA8D3' },
  'Gujarat':          { code: 'GJ', craft: 'Kutch Ajrakh & Patola',   icon: '🧵', bg: '#6A1B2E', accent: '#E09F3E' },
  'Haryana':          { code: 'HR', craft: 'Phulkari & Panja Durrie', icon: '🧶', bg: '#7F4F24', accent: '#E9C46A' },
  'Himachal Pradesh': { code: 'HP', craft: 'Kullu Shawl & Chamba',    icon: '🧣', bg: '#2B4C7E', accent: '#A8DADC' },
  'Jharkhand':        { code: 'JH', craft: 'Sohrai & Paitkar Art',    icon: '🐘', bg: '#4A3728', accent: '#E07A5F' },
  'Karnataka':        { code: 'KA', craft: 'Channapatna & Mysore',    icon: '🧸', bg: '#7B2D26', accent: '#F2CC8F' },
  'Kerala':           { code: 'KL', craft: 'Aranmula & Coir Craft',   icon: '🌴', bg: '#1B4332', accent: '#D4AF37' },
  'Madhya Pradesh':   { code: 'MP', craft: 'Chanderi & Gond Art',     icon: '🌳', bg: '#5F0F40', accent: '#FB8B24' },
  'Maharashtra':      { code: 'MH', craft: 'Paithani & Warli Art',    icon: '💃', bg: '#6F1D1B', accent: '#BB9457' },
  'Manipur':          { code: 'MN', craft: 'Longpi Black Pottery',    icon: '🫖', bg: '#2D3142', accent: '#EF8354' },
  'Meghalaya':        { code: 'ML', craft: 'Ryndia Silk & Cane',      icon: '🧺', bg: '#2D6A4F', accent: '#B7E4C7' },
  'Mizoram':          { code: 'MZ', craft: 'Puanchei Handloom',       icon: '🪡', bg: '#3D405B', accent: '#F2CC8F' },
  'Nagaland':         { code: 'NL', craft: 'Naga Shawl & Woodwork',   icon: '🛡️', bg: '#590D22', accent: '#FFCCD5' },
  'Odisha':           { code: 'OD', craft: 'Pattachitra & Pipili',    icon: '🎡', bg: '#7F1D1D', accent: '#FBBF24' },
  'Punjab':           { code: 'PB', craft: 'Phulkari & Jutti Craft',  icon: '🏵️', bg: '#9A3412', accent: '#FDE047' },
  'Rajasthan':        { code: 'RJ', craft: 'Jaipur Blue Pottery',     icon: '🕌', bg: '#1E3A8A', accent: '#93C5FD' },
  'Sikkim':           { code: 'SK', craft: 'Thangka & Lepcha Weave',  icon: '☸️', bg: '#312E81', accent: '#FCD34D' },
  'Tamil Nadu':       { code: 'TN', craft: 'Kanjeevaram & Thanjavur', icon: '🪔', bg: '#7C2D12', accent: '#F59E0B' },
  'Telangana':        { code: 'TS', craft: 'Pochampally & Bidriware', icon: '💠', bg: '#1F2937', accent: '#D1D5DB' },
  'Tripura':          { code: 'TR', craft: 'Risa Weave & Bamboo',     icon: '🎍', bg: '#14532D', accent: '#86EFAC' },
  'Uttar Pradesh':    { code: 'UP', craft: 'Banarasi Silk & Chikankari', icon: '👑', bg: '#581C87', accent: '#F3E8FF' },
  'Uttarakhand':      { code: 'UK', craft: 'Aipan Folk & Ringaal',    icon: '🏔️', bg: '#7F1D1D', accent: '#FEF3C7' },
  'West Bengal':      { code: 'WB', craft: 'Terracotta & Kantha',     icon: '🪷', bg: '#881337', accent: '#FDE68A' },
  'Delhi':            { code: 'DL', craft: 'Zardozi & Meenakari',     icon: '🏛️', bg: '#78350F', accent: '#FDE68A' },
  'Jammu & Kashmir':  { code: 'JK', craft: 'Pashmina & Papier-Mâché', icon: '🍁', bg: '#4C1D95', accent: '#DDD6FE' },
  'Ladakh':           { code: 'LA', craft: 'Pashmina & Thangka',      icon: '🏔️', bg: '#1E3A8A', accent: '#FDE047' },
  'Puducherry':       { code: 'PY', craft: 'Terracotta & Incense',    icon: '🕯️', bg: '#0F766E', accent: '#CCFBF1' },
  'Chandigarh':       { code: 'CH', craft: 'Phulkari & Woodcraft',    icon: '🌹', bg: '#9F1239', accent: '#FFE4E6' },
  'Andaman & Nicobar Islands': { code: 'AN', craft: 'Shell & Wood Craft', icon: '🐚', bg: '#0E7490', accent: '#CFFAFE' },
  'Dadra & Nagar Haveli and Daman & Diu': { code: 'DD', craft: 'Warli & Tortoise Shell', icon: '🌊', bg: '#1D4ED8', accent: '#DBEAFE' },
  'Lakshadweep':      { code: 'LD', craft: 'Coir & Coral Shell Art',  icon: '🏝️', bg: '#047857', accent: '#D1FAE5' }
};

function getStateLogoSvg(stateName) {
  const meta = STATE_CRAFT_META[stateName] || {
    code: stateName.slice(0, 2).toUpperCase(),
    craft: 'Heritage Craft',
    icon: '🪔',
    bg: '#6B1D1D',
    accent: '#D4AF37'
  };

  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 200">
      <defs>
        <radialGradient id="g" cx="50%" cy="45%" r="65%">
          <stop offset="0%" stop-color="${meta.bg}" stop-opacity="0.92"/>
          <stop offset="100%" stop-color="#1E1010"/>
        </radialGradient>
      </defs>
      <rect width="320" height="200" rx="14" fill="url(#g)"/>
      <rect x="10" y="10" width="300" height="180" rx="10" fill="none" stroke="${meta.accent}" stroke-width="1.5" stroke-opacity="0.55" stroke-dasharray="5 3"/>
      <circle cx="160" cy="84" r="44" fill="${meta.accent}" fill-opacity="0.14" stroke="${meta.accent}" stroke-width="2"/>
      <text x="160" y="96" font-size="38" text-anchor="middle">${meta.icon}</text>
      <rect x="22" y="20" width="42" height="22" rx="6" fill="${meta.accent}"/>
      <text x="43" y="35" font-family="Georgia, serif" font-size="12" font-weight="bold" fill="#1E1010" text-anchor="middle">${meta.code}</text>
      <text x="160" y="152" font-family="Georgia, serif" font-size="15" font-weight="bold" fill="#FDF8F0" text-anchor="middle">${stateName}</text>
      <text x="160" y="172" font-family="system-ui, sans-serif" font-size="11" fill="${meta.accent}" text-anchor="middle">✦ ${meta.craft}</text>
    </svg>
  `.trim();

  return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
}

async function loadStatesDirectory() {
  const statesGrid = document.getElementById('statesGrid');
  if (!statesGrid) return;

  try {
    const [allStates, counts] = await Promise.all([
      apiRequest('/products/states-list'),
      apiRequest('/products/states')
    ]);

    const names = allStates.states || [];
    const byState = {};

    (counts.states || []).forEach((s) => {
      byState[s.state] = s;
    });

    if (names.length === 0) {
      statesGrid.innerHTML =
        '<p>No states configured yet. Ask the admin to add states.</p>';
      return;
    }

    const currentPage =
      window.location.pathname.split('/').pop() || 'index.html';

    // Homepage shows 4 featured states; states.html shows all states
    const visibleStates =
      currentPage === 'states.html' ? names : names.slice(0, 4);

    statesGrid.innerHTML = visibleStates
      .map((name) => {
        const info = byState[name] || {};
        const count = info.product_count || 0;
        const stateLogo = getStateLogoSvg(name);
        const imgSrc = info.sample_image ? resolveImageUrl(info.sample_image) : stateLogo;

        return `
          <a href="products.html?state=${encodeURIComponent(name)}" class="state-card">
            <img
              src="${escapeHTML(imgSrc)}"
              alt="${escapeHTML(name)} Craft Logo"
              onerror="this.onerror=null;this.src='${stateLogo}';"
            />
            <h3>${escapeHTML(name)}</h3>
            <span>${count} Verified Craft${count === 1 ? '' : 's'} →</span>
          </a>
        `;
      })
      .join('');
  } catch (error) {
    console.error('State directory error:', error);
    statesGrid.innerHTML =
      '<p style="color:var(--muted);">State directory unavailable right now.</p>';
  }
}
async function loadStatesDirectory() {
  const statesGrid = document.getElementById('statesGrid');
  if (!statesGrid) return;

  try {
    const [allStates, counts] = await Promise.all([
      apiRequest('/products/states-list'),
      apiRequest('/products/states')
    ]);

    const names = allStates.states || [];
    const byState = {};

    (counts.states || []).forEach((s) => {
      byState[s.state] = s;
    });

    if (names.length === 0) {
      statesGrid.innerHTML =
        '<p>No states configured yet. Ask the admin to add states.</p>';
      return;
    }

    const currentPage =
      window.location.pathname.split('/').pop() || 'index.html';

    // Homepage: show only 4 states.
    // States page: show every state.
    const visibleStates =
      currentPage === 'states.html' ? names : names.slice(0, 4);

    statesGrid.innerHTML = visibleStates
      .map((name) => {
        const info = byState[name] || {};
        const count = info.product_count || 0;

        return `
          <a href="products.html?state=${encodeURIComponent(name)}"
             class="state-card">
            <img
              src="${escapeHTML(info.sample_image || STATE_DEFAULT_IMAGES[name] || '/images/artisan-gift.svg')}"
              alt="${escapeHTML(name)} Craft"
              onerror="this.onerror=null;this.src='/images/artisan-gift.svg';"
            />
            <h3>${escapeHTML(name)}</h3>
            <span>${count} Verified Craft${count === 1 ? '' : 's'} →</span>
          </a>
        `;
      })
      .join('');

  } catch (error) {
    console.error('State directory error:', error);
    statesGrid.innerHTML =
      '<p style="color:var(--muted);">State directory unavailable right now.</p>';
  }
}

function initNewsletter() {
  const form = document.getElementById('newsletterForm');
  if (!form) return;
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const email = document.getElementById('newsletterEmail');
    const note = document.getElementById('newsletterNote');
    if (note) note.textContent = `Thanks! Craft stories and offers are on the way to ${email.value}.`;
    email.value = '';
    showToast('✅ You are subscribed to the HeritageKart newsletter.');
  });
}


/* ============================================================
   HERITAGEKART — DYNAMIC GIFT BUILDER
   Uses real products loaded from the existing /api/products API.
   Uses the existing authenticated Buyer cart functionality.
   ============================================================ */

let giftCurrentBundle = [];
let giftBuilderInitialized = false;

function initGiftBuilder() {
  if (giftBuilderInitialized) return;

  const budgetInput = document.getElementById('giftBudget');
  const categoryContainer = document.getElementById('giftCategoryOptions');
  const stateSelect = document.getElementById('giftState');

  if (!budgetInput || !categoryContainer || !stateSelect) return;

  giftBuilderInitialized = true;

  // Only use products currently available in the catalogue.
  const availableProducts = homeAllProducts.filter(
    product => Number(product.stock) > 0 && Number(product.price) > 0
  );

  // Populate available categories dynamically.
  const categories = [...new Set(
    availableProducts.map(product => product.category).filter(Boolean)
  )].sort();

  const categoryIcons = {
    'Home Decor': '🏺',
    'Handloom Fabrics': '🧵',
    'Textiles': '🧣',
    'Banarasi Sarees': '👘',
    'Kashmiri Shawls': '🧣',
    'Madhubani Paintings': '🎨',
    'Blue Pottery': '🏺',
    'Wooden Toys': '🧸',
    'Tribal Jewellery': '💎',
    'Artisan Gifts': '🎁'
  };

  categoryContainer.innerHTML = categories.length
    ? categories.map((category, index) => `
        <label class="gift-category-option">
          <input type="checkbox" name="giftCategory"
            value="${escapeHTML(category)}"
            ${index === 0 ? '' : ''}>
          <span>${categoryIcons[category] || '✦'}
            ${escapeHTML(category)}
          </span>
        </label>
      `).join('')
    : '<span class="gift-loading">No product categories available.</span>';

  // Populate Indian states from actual catalogue products.
  const states = [...new Set(
    availableProducts.map(product => product.state).filter(Boolean)
  )].sort();

  stateSelect.innerHTML =
    '<option value="">Any state — surprise me</option>' +
    states.map(state => `
      <option value="${escapeHTML(state)}">${escapeHTML(state)}</option>
    `).join('');

  // Budget display.
  budgetInput.addEventListener('input', () => {
    document.getElementById('giftBudgetValue').textContent =
      formatINR(budgetInput.value);
  });

  // Build button.
  document.getElementById('buildGiftBtn').addEventListener('click', () => {
    generateGiftBundle();
  });

  // Reshuffle button.
  document.getElementById('reshuffleGiftBtn').addEventListener('click', () => {
    generateGiftBundle();
  });

  // Add bundle to the existing cart.
  document.getElementById('addGiftToCartBtn').addEventListener('click', addGiftBundleToCart);

  // Initial setup.
  if (availableProducts.length === 0) {
    categoryContainer.innerHTML =
      '<span class="gift-loading">No in-stock products available.</span>';
  }
}


// Generate a randomized bundle within the selected budget.
function generateGiftBundle() {
  const budget = Number(document.getElementById('giftBudget').value);
  const selectedState = document.getElementById('giftState').value;

  const selectedCategories = [
    ...document.querySelectorAll('input[name="giftCategory"]:checked')
  ].map(input => input.value);

  // Filter using actual database products.
  let matchingProducts = homeAllProducts.filter(product => {
    const price = Number(product.price);

    if (Number(product.stock) <= 0 || price <= 0 || price > budget) {
      return false;
    }

    if (selectedState && product.state !== selectedState) {
      return false;
    }

    if (
      selectedCategories.length > 0 &&
      !selectedCategories.includes(product.category)
    ) {
      return false;
    }

    return true;
  });

  const content = document.getElementById('giftBundleContent');
  const summary = document.getElementById('giftBundleSummary');

  if (matchingProducts.length === 0) {
    giftCurrentBundle = [];
    summary.classList.add('hidden');

    content.innerHTML = `
      <div class="gift-empty-state">
        <div class="gift-empty-icon">🔍</div>
        <h3>No matching treasures found</h3>
        <p>Try increasing your budget, selecting another state,
          or choosing different interests.</p>
        <span>More treasures await you!</span>
      </div>
    `;
    return;
  }

  // Randomize the matching products.
  matchingProducts = matchingProducts
    .map(product => ({ product, random: Math.random() }))
    .sort((a, b) => a.random - b.random)
    .map(item => item.product);

  const bundle = [];
  let total = 0;

  // Choose up to five products without exceeding budget.
  for (const product of matchingProducts) {
    const price = Number(product.price);

    if (bundle.length >= 5) break;

    if (total + price <= budget) {
      bundle.push(product);
      total += price;
    }
  }

  if (bundle.length === 0) {
    content.innerHTML = `
      <div class="gift-empty-state">
        <div class="gift-empty-icon">🎁</div>
        <h3>Let's try another budget</h3>
        <p>We couldn't find a suitable combination within this budget.</p>
      </div>
    `;
    summary.classList.add('hidden');
    return;
  }

  giftCurrentBundle = bundle;

  // Render the actual selected products.
  content.innerHTML = bundle.map(product => `
    <article class="gift-product-row">
      <a class="gift-product-image"
         href="product-details.html?id=${encodeURIComponent(product.id)}">
        <img src="${escapeHTML(product.image || '/images/home-decor.svg')}"
          alt="${escapeHTML(product.name)}"
          onerror="this.onerror=null;this.src='/images/home-decor.svg';">
      </a>

      <div class="gift-product-info">
        <h4>${escapeHTML(product.name)}</h4>
        <p>📍 ${escapeHTML(product.state)} ·
          ${escapeHTML(product.category)}</p>
        <span class="gift-product-tag">✦ Verified Craft</span>
      </div>

      <div class="gift-product-price">
        ${formatINR(product.price)}
      </div>
    </article>
  `).join('');

  // Update total and remaining budget.
  const remaining = budget - total;

  document.getElementById('giftBundleTotal').textContent =
    formatINR(total);

  document.getElementById('giftItemCount').textContent =
    `${bundle.length} ${bundle.length === 1 ? 'item' : 'items'} selected`;

  const status = document.getElementById('giftBudgetStatus');

  status.classList.remove('gift-over-budget');
  status.textContent =
    `${formatINR(remaining)} left from your ${formatINR(budget)} budget`;

  summary.classList.remove('hidden');

  // Small scroll adjustment on mobile.
  if (window.innerWidth <= 800) {
    summary.scrollIntoView({
      behavior: 'smooth',
      block: 'nearest'
    });
  }
}


// Add every selected product to the existing buyer cart.
async function addGiftBundleToCart() {
  if (!giftCurrentBundle.length) {
    showToast('Please create a gift bundle first.');
    return;
  }

  const token = getAuthToken();
  const user = getStoredUser();

  // Respect the existing role-based shopping restrictions.
  if (!token || !user) {
    showToast('🔐 Please sign in as a Buyer to add your gift bundle.');

    setTimeout(() => {
      window.location.href =
        `login.html?redirect=${encodeURIComponent(window.location.href)}`;
    }, 650);

    return;
  }

  if (user.role !== 'buyer') {
    showToast('⛔ Only Buyer accounts can add products to the cart.');
    return;
  }

  const button = document.getElementById('addGiftToCartBtn');

  button.disabled = true;
  button.textContent = 'Adding your gifts...';

  try {
    let addedCount = 0;

    // Use the same cart API helper as ordinary product cards.
    for (const product of giftCurrentBundle) {
      await addItemToCart({
        id: product.id,
        name: product.name,
        price: product.price,
        stock: product.stock
      }, 1);

      addedCount++;
    }

    showToast(`🎁 ${addedCount} gift items added to your cart!`);
  } catch (error) {
    showToast('❌ Could not add the complete bundle: ' + error.message);
  } finally {
    button.disabled = false;
    button.textContent = '🛒 Add Bundle to Cart';
  }
}