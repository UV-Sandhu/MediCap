const openStack = [];

function syncScrollLock() {
  document.body.style.overflow = openStack.length > 0 ? 'hidden' : '';
}

function showBackdrop(id, kind) {
  const el = document.getElementById(id);
  if (!el) return;
  el.hidden = false;
  el.dataset.mcOpen = 'true';
  if (!openStack.some((item) => item.id === id)) {
    openStack.push({ id, kind });
  }
  syncScrollLock();

  if (!el.dataset.mcBackdropBound) {
    el.addEventListener('click', (event) => {
      if (event.target === el) {
        if (kind === 'drawer') closeDrawer(id);
        else closeModal(id);
      }
    });
    el.dataset.mcBackdropBound = 'true';
  }
}

function hideBackdrop(id) {
  const el = document.getElementById(id);
  if (el) {
    el.hidden = true;
    delete el.dataset.mcOpen;
  }
  const idx = openStack.findIndex((item) => item.id === id);
  if (idx >= 0) openStack.splice(idx, 1);
  syncScrollLock();
}

export function openModal(id) {
  showBackdrop(id, 'modal');
}

export function closeModal(id) {
  hideBackdrop(id);
}

export function openDrawer(id) {
  showBackdrop(id, 'drawer');
}

export function closeDrawer(id) {
  hideBackdrop(id);
}

export function confirmDialog({
  title = 'Confirm action',
  message = 'Are you sure you want to continue?',
  confirmText = 'Confirm',
  cancelText = 'Cancel',
  tone = 'primary'
} = {}) {
  return new Promise((resolve) => {
    const backdrop = document.createElement('div');
    backdrop.className = 'mc-modal-backdrop';
    const dialogId = `mc-confirm-${Date.now()}`;
    backdrop.id = dialogId;

    const modal = document.createElement('div');
    modal.className = 'mc-modal';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');

    const head = document.createElement('div');
    head.className = 'mc-modal-header';
    const h = document.createElement('h3');
    h.textContent = title;
    head.appendChild(h);

    const body = document.createElement('div');
    body.className = 'mc-modal-body';
    const p = document.createElement('p');
    p.className = 'mc-muted';
    p.textContent = message;
    body.appendChild(p);

    const foot = document.createElement('div');
    foot.className = 'mc-modal-footer';

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'mc-btn mc-btn-secondary mc-btn-md';
    cancelBtn.textContent = cancelText;

    const confirmBtn = document.createElement('button');
    confirmBtn.type = 'button';
    confirmBtn.className = `mc-btn mc-btn-${tone === 'danger' ? 'danger' : 'primary'} mc-btn-md`;
    confirmBtn.textContent = confirmText;

    let done = false;
    const finish = (result) => {
      if (done) return;
      done = true;
      hideBackdrop(dialogId);
      backdrop.remove();
      resolve(result);
    };

    cancelBtn.addEventListener('click', () => finish(false));
    confirmBtn.addEventListener('click', () => finish(true));
    backdrop.addEventListener('click', (event) => {
      if (event.target === backdrop) finish(false);
    });

    foot.append(cancelBtn, confirmBtn);
    modal.append(head, body, foot);
    backdrop.appendChild(modal);
    document.body.appendChild(backdrop);

    openStack.push({ id: dialogId, kind: 'confirm', cancel: () => finish(false) });
    syncScrollLock();
    confirmBtn.focus();
  });
}

document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || openStack.length === 0) return;
  const top = openStack[openStack.length - 1];
  if (top.cancel) top.cancel();
  else if (top.kind === 'drawer') closeDrawer(top.id);
  else closeModal(top.id);
});
