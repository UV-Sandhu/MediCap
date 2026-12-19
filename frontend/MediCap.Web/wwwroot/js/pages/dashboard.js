import { api } from '../api.js';
import { createPoller } from '../polling.js';
import { formatEta, formatNumber, formatRelative, formatTime } from '../format.js';
import { alertTitle, shortStation } from '../labels.js';

const subtitleEl = document.getElementById('dash-subtitle');
const livePill = document.getElementById('dash-live-pill');
const liveText = livePill?.querySelector('[data-live-text]');
const statTypes = document.getElementById('dash-stat-types');
const statUnits = document.getElementById('dash-stat-units');
const statLow = document.getElementById('dash-stat-low');
const statExpiry = document.getElementById('dash-stat-expiry');
const statExpiryHint = document.getElementById('dash-stat-expiry-hint');
const transfersCount = document.getElementById('dash-transfers-count');
const transfersTbody = document.getElementById('dash-transfers-tbody');
const thDirection = document.getElementById('dash-th-direction');
const alertsCount = document.getElementById('dash-alerts-count');
const alertsList = document.getElementById('dash-alerts-list');

const isAdmin = Boolean(window.__mcIsAdmin);

function wireRowNavigation(root) {
  root.querySelectorAll('[data-href]').forEach((row) => {
    if (row.dataset.navBound) return;
    row.dataset.navBound = 'true';
    row.addEventListener('click', () => {
      window.location.assign(row.dataset.href);
    });
    row.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        window.location.assign(row.dataset.href);
      }
    });
  });
}

function statusSlug(status) {
  return String(status || '').replace(/\s+/g, '').replace(/-/g, '').toLowerCase();
}

function renderTransfers(transfers) {
  if (!transfersTbody) return;
  const showDir = transfers.some((t) => Boolean(t.direction));
  if (thDirection) thDirection.hidden = !showDir;

  transfersTbody.textContent = '';
  for (const tr of transfers) {
    const row = document.createElement('tr');
    row.className = 'mc-row-clickable';
    row.dataset.href = `/transfers/${tr.transferId}`;
    row.tabIndex = 0;

    const idCell = document.createElement('td');
    const strong = document.createElement('strong');
    strong.textContent = tr.code;
    idCell.appendChild(strong);

    const routeCell = document.createElement('td');
    routeCell.textContent = `${shortStation(tr.sourceStationName)} → ${shortStation(tr.destinationStationName)}`;

    const dirCell = document.createElement('td');
    dirCell.hidden = !showDir;
    if (tr.direction) {
      const tag = document.createElement('span');
      const isOut = tr.direction.toLowerCase() === 'outbound';
      tag.className = `mc-direction ${isOut ? 'mc-direction-outbound' : 'mc-direction-inbound'}`;
      tag.textContent = `${isOut ? '↑' : '↓'} ${tr.direction}`;
      dirCell.appendChild(tag);
    }

    const statusCell = document.createElement('td');
    const pill = document.createElement('span');
    pill.className = `mc-pill mc-pill-${statusSlug(tr.status)}`;
    pill.textContent = tr.status;
    statusCell.appendChild(pill);

    const etaCell = document.createElement('td');
    etaCell.className = 'mc-muted';
    etaCell.textContent = formatEta(tr.etaAt);

    row.append(idCell, routeCell, dirCell, statusCell, etaCell);
    transfersTbody.appendChild(row);
  }
  wireRowNavigation(transfersTbody);
}

function renderAlerts(alerts) {
  if (!alertsList) return;
  if (!alerts || alerts.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'mc-empty';
    const h = document.createElement('h3');
    h.textContent = 'Nothing needs attention';
    const p = document.createElement('p');
    p.textContent = 'All alerts have been acknowledged.';
    empty.append(h, p);
    alertsList.replaceChildren(empty);
    return;
  }

  const frag = document.createDocumentFragment();
  for (const alert of alerts) {
    const isCrit = String(alert.severity).toLowerCase() === 'critical';
    const tone = alert.alertType === 'Near_Expiry' && !isCrit
      ? 'nearexpiry'
      : String(alert.severity || 'info').toLowerCase();

    const card = document.createElement('a');
    card.href = '/alerts';
    card.className = `mc-alert-card mc-alert-${tone}`;

    const top = document.createElement('div');
    top.className = 'mc-alert-top';

    const title = document.createElement('span');
    title.className = 'mc-alert-title';
    title.textContent = alertTitle(alert.alertType);

    const time = document.createElement('span');
    time.className = 'mc-alert-time';
    time.textContent = formatRelative(alert.createdAt);

    top.append(title, time);

    const msg = document.createElement('div');
    msg.className = 'mc-alert-msg';
    msg.textContent = alert.message;

    card.append(top, msg);
    frag.appendChild(card);
  }
  alertsList.replaceChildren(frag);
}

function applySummary(summary) {
  if (!summary) return;
  if (subtitleEl && summary.scope?.label) {
    subtitleEl.textContent = isAdmin
      ? `Master control view · ${summary.scope.label}`
      : `Station view · ${summary.scope.label}`;
  }
  if (statTypes) statTypes.textContent = formatNumber(summary.medicineTypes);
  if (statUnits) statUnits.textContent = formatNumber(summary.unitsAvailable);
  if (statLow) {
    statLow.textContent = formatNumber(summary.lowStockItems);
    statLow.classList.toggle('mc-stat-value-warn', summary.lowStockItems > 0);
  }
  if (statExpiry) {
    statExpiry.textContent = formatNumber(summary.nearExpiryBatches);
    statExpiry.classList.toggle('mc-stat-value-warn', summary.nearExpiryBatches > 0);
  }
  if (statExpiryHint) {
    statExpiryHint.textContent = `Expiring within ${summary.nearExpiryDays} days`;
  }
  if (transfersCount) {
    transfersCount.textContent = `${summary.activeTransferCount} active`;
  }
  if (alertsCount) {
    alertsCount.textContent = `${summary.openAlertCount} open`;
  }

  renderTransfers(summary.activeTransfers || []);
  renderAlerts(summary.criticalAlerts || []);

  if (livePill) livePill.classList.remove('mc-live-pill-offline');
  if (liveText) liveText.textContent = `Live · Updated ${formatTime(summary.generatedAt)}`;
}

wireRowNavigation(document);

if (statTypes) {
  const poller = createPoller(() => api.get('/dashboard/summary'), 5000, {
    onData: applySummary,
    onError: () => {
      if (livePill) livePill.classList.add('mc-live-pill-offline');
      if (liveText) liveText.textContent = 'Offline · retrying';
    }
  });
  poller.start();
}
