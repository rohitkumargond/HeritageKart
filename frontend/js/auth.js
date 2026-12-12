// ============================================================================
// Unified Login & Registration Script (frontend/js/auth.js)
// Automatically routes authenticated users into their role-isolated portal.
// ============================================================================

async function loadRegistrationStates() {
  const sel = document.getElementById('regState');
  if (!sel) return;
  try {
    const data = await apiRequest('/products/states-list');
    const states = data.states || [];
    if (states.length) {
      sel.innerHTML = '<option value="">Select State</option>' +
        states.map((s) => `<option value="${escapeHTML(s)}">${escapeHTML(s)}</option>`).join('');
    }
  } catch {
    // Fallback if API is offline
  }
}

document.addEventListener('DOMContentLoaded', () => {
  const showLoginTab = document.getElementById('showLoginTab');
  const showRegisterTab = document.getElementById('showRegisterTab');
  const loginForm = document.getElementById('loginForm');
  const registerForm = document.getElementById('registerForm');
  const accountTypeSelect = document.getElementById('regAccountType');
  const sellerFields = document.getElementById('sellerRegFields');

  showLoginTab.addEventListener('click', () => {
    showLoginTab.classList.add('active');
    showRegisterTab.classList.remove('active');
    loginForm.classList.remove('hidden');
    registerForm.classList.add('hidden');
    document.getElementById('authAlert').innerHTML = '';
  });

  showRegisterTab.addEventListener('click', () => {
    showRegisterTab.classList.add('active');
    showLoginTab.classList.remove('active');
    registerForm.classList.remove('hidden');
    loginForm.classList.add('hidden');
    document.getElementById('authAlert').innerHTML = '';
  });

  accountTypeSelect.addEventListener('change', () => {
    sellerFields.classList.toggle('hidden', accountTypeSelect.value !== 'seller');
  });

  loadRegistrationStates();

  const urlParams = new URLSearchParams(window.location.search);
  const requestedRedirect = urlParams.get('redirect');

  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = document.getElementById('loginEmail').value.trim();
    const password = document.getElementById('loginPassword').value;

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      showAlert('authAlert', 'Please enter a valid email address.', 'error');
      return;
    }
    if (!password) {
      showAlert('authAlert', 'Please enter your password.', 'error');
      return;
    }

    try {
      const data = await apiRequest('/users/login', {
        method: 'POST',
        body: JSON.stringify({ email, password })
      });

      saveAuthSession(data.token, data.user);
      showAlert('authAlert', `Signed in as ${data.user.role.replace('_', ' ')}! Loading portal...`, 'success');

      let backPage = 'index.html';
      const ref = document.referrer;
      if (ref && ref.includes(location.origin) && !ref.includes('login.html')) {
        backPage = ref.replace(location.origin + '/', '') || 'index.html';
      }
      const target =
        data.user.role === 'buyer'
          ? requestedRedirect || backPage
          : data.redirectPortal || 'dashboard.html';

      setTimeout(() => {
        window.location.href = target;
      }, 600);
    } catch (error) {
      showAlert('authAlert', error.message, 'error');
    }
  });

  registerForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const accountType = accountTypeSelect.value;
    const name = document.getElementById('regName').value.trim();
    const email = document.getElementById('regEmail').value.trim();
    const password = document.getElementById('regPassword').value;
    const phone = document.getElementById('regPhone').value.trim();
    const address = document.getElementById('regAddress').value.trim();
    const storeName = document.getElementById('regStoreName').value.trim();
    const craftDiscipline = document.getElementById('regDiscipline').value.trim();
    const registeredState = document.getElementById('regState').value;

    if (name.length < 2) return showAlert('authAlert', 'Enter your full name.', 'error');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return showAlert('authAlert', 'Enter a valid email.', 'error');
    if (password.length < 6) return showAlert('authAlert', 'Password must be at least 6 characters.', 'error');
    if (!/^\d{10}$/.test(phone)) return showAlert('authAlert', 'Enter a valid 10-digit mobile number.', 'error');
    if (address.length < 8) return showAlert('authAlert', 'Enter a complete address.', 'error');
    if (accountType === 'seller' && (!storeName || !craftDiscipline || !registeredState)) {
      return showAlert('authAlert', 'Provide Guild Name, Craft Discipline, and State of Origin.', 'error');
    }

    try {
      const data = await apiRequest('/users/register', {
        method: 'POST',
        body: JSON.stringify({
          name, email, password, phone, address,
          accountType, storeName, craftDiscipline, registeredState
        })
      });

      saveAuthSession(data.token, data.user);
      showAlert('authAlert', data.message, 'success');
      setTimeout(() => {
        window.location.href = data.redirectPortal || 'dashboard.html';
      }, 700);
    } catch (error) {
      showAlert('authAlert', error.message, 'error');
    }
  });
});