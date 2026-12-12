// ============================================================================
// Products Catalog Script (frontend/js/products.js)
// Fetches the full catalog ONCE, then filters client-side so the sidebar can
// show live category counts, a price slider and instant re-sorting.
// ============================================================================

const CATALOG_PAGE_SIZE = 12;

let catalogAll = [];
let catalogFiltered = [];
let catalogShown = 0;
let activeCategory = 'All';

async function loadFilterStates(selected) {
  const sel = document.getElementById('stateFilter');
  if (!sel) return;
  try {
    const data = await apiRequest('/products/states-list');
    const states = data.states || [];
    if (!states.length) return;
    sel.innerHTML = '<option value="All">All States</option>' +
      states.map((s) => `<option value="${escapeHTML(s)}">${escapeHTML(s)}</option>`).join('');
    sel.value = selected || 'All';
    // If the selected state still has no products, the empty-state message
    // rendered by applyFilters() will explain that clearly.
  } catch {
    // Keep the hardcoded fallback options on failure.
  }
}

document.addEventListener('DOMContentLoaded', () => {
  if (!requireStorefrontAccess()) return;

  const searchInput = document.getElementById('searchInput');
  const stateFilter = document.getElementById('stateFilter');
  const sortSelect = document.getElementById('sortSelect');
  const priceRange = document.getElementById('priceRange');
  const resetBtn = document.getElementById('resetFiltersBtn');

  // Pre-fill filters if user navigated from a State or Category link
  const urlParams = new URLSearchParams(window.location.search);
  const requestedState = urlParams.get('state');
  if (requestedState && stateFilter) stateFilter.value = requestedState;
  if (urlParams.get('category')) activeCategory = urlParams.get('category');
  if (urlParams.get('search') && searchInput) searchInput.value = urlParams.get('search');

  // Load admin-managed states into the filter, preserving the selected state.
  loadFilterStates(requestedState);
  loadCatalog();

  // Live filtering (no Apply button needed)
  searchInput?.addEventListener('input', applyFilters);
  stateFilter?.addEventListener('change', applyFilters);
  sortSelect?.addEventListener('change', applyFilters);

  priceRange?.addEventListener('input', () => {
    const val = Number(priceRange.value);
    const label = document.getElementById('priceRangeValue');
    if (label) label.textContent = val >= 20000 ? 'Any Price' : formatINR(val);
    applyFilters();
  });

  resetBtn?.addEventListener('click', () => {
    if (searchInput) searchInput.value = '';
    if (stateFilter) stateFilter.value = 'All';
    if (sortSelect) sortSelect.value = 'default';
    if (priceRange) {
      priceRange.value = 20000;
      const label = document.getElementById('priceRangeValue');
      if (label) label.textContent = 'Any Price';
    }
    activeCategory = 'All';
    window.history.replaceState({}, '', 'products.html');
    applyFilters();
  });

  document.getElementById('loadMoreBtn')?.addEventListener('click', renderMore);

  const backTop = document.getElementById('backToTopBtn');
  if (backTop && !backTop.dataset.bound) {
    backTop.dataset.bound = '1';
    backTop.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
  }
});

async function loadCatalog() {
  const grid = document.getElementById('productsGrid');
  try {
    const data = await apiRequest('/products');
    catalogAll = data.products || [];
    buildCategoryList();
    applyFilters();
  } catch (error) {
    if (grid) grid.innerHTML = `<div class="alert alert-error">${escapeHTML(error.message)}</div>`;
  }
}

/** Build the sidebar category list with live counts from the full catalog. */
function buildCategoryList() {
  const list = document.getElementById('categoryList');
  const countAll = document.getElementById('countAll');
  if (!list) return;

  if (countAll) countAll.textContent = catalogAll.length;

  const counts = {};
  catalogAll.forEach((p) => {
    counts[p.category] = (counts[p.category] || 0) + 1;
  });

  const rest = Object.keys(counts)
    .sort()
    .map(
      (cat) =>
        `<li data-cat="${escapeHTML(cat)}" class="${cat === activeCategory ? 'active' : ''}">
           ${escapeHTML(cat)} <span>${counts[cat]}</span>
         </li>`
    )
    .join('');

  // Keep the "All Crafts" row, replace the rest
  const allRow = list.querySelector('li[data-cat="All"]');
  list.innerHTML = '';
  if (allRow) list.appendChild(allRow);
  list.insertAdjacentHTML('beforeend', rest);
  allRow?.classList.toggle('active', activeCategory === 'All');

  list.querySelectorAll('li').forEach((li) => {
    li.addEventListener('click', () => {
      activeCategory = li.dataset.cat;
      list.querySelectorAll('li').forEach((x) => x.classList.remove('active'));
      li.classList.add('active');
      applyFilters();
    });
  });
}

/** Apply search / state / category / price / sort on the in-memory catalog. */
function applyFilters() {
  const search = (document.getElementById('searchInput')?.value || '').trim().toLowerCase();
  const state = document.getElementById('stateFilter')?.value || 'All';
  const sort = document.getElementById('sortSelect')?.value || 'default';
  const maxPrice = Number(document.getElementById('priceRange')?.value || 20000);

  catalogFiltered = catalogAll.filter((p) => {
    if (state !== 'All' && p.state !== state) return false;
    if (activeCategory !== 'All' && p.category !== activeCategory) return false;
    if (maxPrice < 20000 && Number(p.price) > maxPrice) return false;
    if (search) {
      const hay = `${p.name} ${p.category} ${p.state} ${p.artisan_name || ''}`.toLowerCase();
      if (!hay.includes(search)) return false;
    }
    return true;
  });

  if (sort === 'price_asc') catalogFiltered.sort((a, b) => a.price - b.price);
  else if (sort === 'price_desc') catalogFiltered.sort((a, b) => b.price - a.price);
  else if (sort === 'name_asc') catalogFiltered.sort((a, b) => a.name.localeCompare(b.name));

  catalogShown = 0;
  const grid = document.getElementById('productsGrid');
  if (grid) grid.innerHTML = '';

  const resultsCount = document.getElementById('resultsCount');
  if (resultsCount) {
    resultsCount.textContent = `Showing ${catalogFiltered.length} handcrafted treasure${catalogFiltered.length === 1 ? '' : 's'}`;
  }

  if (catalogFiltered.length === 0) {
    const activeState = document.getElementById('stateFilter')?.value || 'All';
    if (grid) {
      grid.innerHTML = `
        <div class="card-panel" style="grid-column:1 / -1; text-align:center; padding:2.5rem;">
          <h3>No items found${activeState !== 'All' ? ` in ${escapeHTML(activeState)}` : ''}</h3>
          <p style="color:var(--muted); margin-top:0.5rem;">There are no products here yet. Try another state or clear your filters.</p>
          <button type="button" class="btn btn-outline" onclick="document.getElementById('resetFiltersBtn').click()" style="margin-top:0.8rem;">Clear Filters</button>
        </div>
      `;
    }
    document.getElementById('loadMoreBtn')?.classList.add('hidden');
    return;
  }

  renderMore();
}

function renderMore() {
  const grid = document.getElementById('productsGrid');
  const loadMoreBtn = document.getElementById('loadMoreBtn');
  if (!grid) return;

  const next = catalogFiltered.slice(catalogShown, catalogShown + CATALOG_PAGE_SIZE);
  if (next.length === 0) return;

  const wrap = document.createElement('div');
  wrap.innerHTML = next.map(createProductCardHTML).join('');
  bindAddToCartButtons(wrap);
  while (wrap.firstElementChild) grid.appendChild(wrap.firstElementChild);

  catalogShown += next.length;

  if (loadMoreBtn) {
    const hasMore = catalogShown < catalogFiltered.length;
    loadMoreBtn.classList.toggle('hidden', !hasMore);
    if (hasMore) loadMoreBtn.textContent = `Load More Products (${catalogFiltered.length - catalogShown} left)`;
  }
}
