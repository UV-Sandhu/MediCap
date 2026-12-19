const TOAST_DURATION_MS = 4000;

function getRoot() {
  let root = document.getElementById('mc-toast-root');
  if (!root) {
    root = document.createElement('div');
    root.id = 'mc-toast-root';
    root.className = 'mc-toast-root';
    root.setAttribute('aria-live', 'polite');
    document.body.appendChild(root);
  }
  return root;
}

function show(tone, text) {
  const root = getRoot();
  const el = document.createElement('div');
  el.className = `mc-toast mc-toast-${tone}`;
  el.setAttribute('role', tone === 'error' ? 'alert' : 'status');

  const dot = document.createElement('span');
  dot.className = 'mc-toast-dot';
  dot.setAttribute('aria-hidden', 'true');

  const msg = document.createElement('span');
  msg.className = 'mc-toast-msg';
  msg.textContent = String(text ?? '');

  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'mc-toast-close';
  close.setAttribute('aria-label', 'Dismiss notification');
  close.textContent = '×';

  let timer = null;
  const dismiss = () => {
    if (timer) clearTimeout(timer);
    el.classList.add('mc-toast-leaving');
    setTimeout(() => el.remove(), 180);
  };

  close.addEventListener('click', dismiss);
  el.append(dot, msg, close);
  root.appendChild(el);

  timer = setTimeout(dismiss, TOAST_DURATION_MS);
  return { dismiss };
}

export const toast = {
  success: (text) => show('success', text),
  error: (text) => show('error', text),
  info: (text) => show('info', text)
};

window.mcToast = toast;
export default toast;
