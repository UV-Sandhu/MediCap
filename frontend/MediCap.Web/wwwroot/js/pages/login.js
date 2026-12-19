const form = document.getElementById('mc-login-form');
const identifierInput = document.getElementById('Identifier');
const passwordInput = document.getElementById('Password');
const toggleBtn = document.getElementById('mc-toggle-password');
const errorBox = document.getElementById('mc-login-error');
const submitBtn = document.getElementById('mc-login-submit');

if (toggleBtn && passwordInput) {
  toggleBtn.addEventListener('click', () => {
    const showing = passwordInput.type === 'text';
    passwordInput.type = showing ? 'password' : 'text';
    toggleBtn.textContent = showing ? 'Show' : 'Hide';
    toggleBtn.setAttribute('aria-pressed', String(!showing));
    toggleBtn.setAttribute('aria-label', showing ? 'Show password' : 'Hide password');
    passwordInput.focus();
  });
}

function showError(msg) {
  if (!errorBox) return;
  errorBox.textContent = msg;
  errorBox.hidden = false;
}

function clearError() {
  if (!errorBox) return;
  errorBox.textContent = '';
  errorBox.hidden = true;
}

if (identifierInput) {
  identifierInput.addEventListener('input', clearError);
}
if (passwordInput) {
  passwordInput.addEventListener('input', clearError);
}

if (form && identifierInput && passwordInput && submitBtn) {
  form.addEventListener('submit', (event) => {
    const identifier = identifierInput.value.trim();
    const password = passwordInput.value;

    if (!identifier || !password) {
      event.preventDefault();
      showError('Please enter both your username or email and your password.');
      (!identifier ? identifierInput : passwordInput).focus();
      return;
    }

    clearError();
    submitBtn.disabled = true;
    submitBtn.textContent = 'Signing in...';
  });
}
