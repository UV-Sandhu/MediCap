import { api } from './api.js';
import { createPoller } from './polling.js';

const badge = document.getElementById('mc-alert-badge');
const sidebar = document.getElementById('mc-sidebar');
const backdrop = document.getElementById('mc-sidebar-backdrop');
const menuBtn = document.getElementById('mc-menu-btn');
const closeBtn = document.getElementById('mc-drawer-close');

function setBadge(count) {
  if (!badge) return;
  const n = Number(count) || 0;
  if (n <= 0) {
    badge.hidden = true;
    badge.textContent = '0';
  } else {
    badge.textContent = String(n);
    badge.hidden = false;
  }
}

const badgePoller = badge
  ? createPoller(() => api.get('/alerts/count'), 10000, {
      onData: (data) => setBadge(data?.open ?? 0)
    })
  : null;

export function refreshAlertCount() {
  return badgePoller ? badgePoller.refresh() : Promise.resolve();
}

window.mcRefreshAlertCount = refreshAlertCount;

if (badgePoller) {
  badgePoller.start();
}

function openDrawer() {
  if (!sidebar || !backdrop) return;
  sidebar.classList.add('mc-sidebar-open');
  backdrop.hidden = false;
  document.body.style.overflow = 'hidden';
}

function closeDrawer() {
  if (!sidebar || !backdrop) return;
  sidebar.classList.remove('mc-sidebar-open');
  backdrop.hidden = true;
  document.body.style.overflow = '';
}

if (menuBtn) menuBtn.addEventListener('click', openDrawer);
if (closeBtn) closeBtn.addEventListener('click', closeDrawer);
if (backdrop) backdrop.addEventListener('click', closeDrawer);

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && sidebar?.classList.contains('mc-sidebar-open')) {
    closeDrawer();
  }
});
