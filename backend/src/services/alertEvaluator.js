import { query } from '../db/pool.js';
import env from '../config/env.js';
import { batchFlags } from '../utils/stock.js';
import { createAlertIfNew } from './alertService.js';

let evaluating = false;
let schedulerHandle = null;

function formatDateOnly(val) {
  if (val instanceof Date) {
    return val.toISOString().slice(0, 10);
  }
  return String(val).slice(0, 10);
}

export async function evaluateStockAlerts() {
  // 1. Evaluate Low_Stock
  const lowStockRows = await query(
    `SELECT st.station_id, st.medicine_id, s.station_name, m.medicine_name, st.minimum_stock,
            COALESCE(SUM(
              CASE WHEN i.condition_status = 'Usable' AND b.expiry_date >= CURDATE()
                   THEN i.quantity - i.reserved_quantity
                   ELSE 0
              END
            ), 0) AS usable_total
     FROM station_medicine_settings st
     JOIN stations s ON s.station_id = st.station_id
     JOIN medicines m ON m.medicine_id = st.medicine_id
     LEFT JOIN medicine_batches b ON b.medicine_id = st.medicine_id
     LEFT JOIN inventory i ON i.batch_id = b.batch_id AND i.station_id = st.station_id
     WHERE s.status = 'Active'
     GROUP BY st.station_id, st.medicine_id, s.station_name, m.medicine_name, st.minimum_stock
     HAVING usable_total < st.minimum_stock`
  );

  const activeLowMedPairs = new Set();
  const activeLowStationWithNullBatch = new Set();

  for (const row of lowStockRows) {
    const stationId = Number(row.station_id);
    const medicineId = Number(row.medicine_id);
    const usableTotal = Number(row.usable_total);
    const minimumStock = Number(row.minimum_stock);
    activeLowMedPairs.add(`${stationId}:${medicineId}`);

    const batchRows = await query(
      `SELECT i.batch_id
       FROM inventory i
       JOIN medicine_batches b ON b.batch_id = i.batch_id
       WHERE i.station_id = ? AND b.medicine_id = ?
       ORDER BY i.quantity DESC, i.batch_id ASC
       LIMIT 1`,
      [stationId, medicineId]
    );
    const batchId = batchRows.length > 0 ? Number(batchRows[0].batch_id) : null;
    if (batchId === null) {
      activeLowStationWithNullBatch.add(stationId);
    }

    const message = `${row.medicine_name} at ${row.station_name}: ${usableTotal} units, minimum is ${minimumStock}`;

    await createAlertIfNew({
      alertType: 'Low_Stock',
      severity: 'Warning',
      message,
      stationId,
      batchId
    });
  }

  // Auto-clear Low_Stock alerts whose condition no longer holds
  const openLowAlerts = await query(
    `SELECT a.alert_id, a.station_id, a.batch_id, b.medicine_id
     FROM alerts a
     LEFT JOIN medicine_batches b ON b.batch_id = a.batch_id
     WHERE a.is_acknowledged = 0 AND a.alert_type = 'Low_Stock'`
  );

  for (const alert of openLowAlerts) {
    const stationId = Number(alert.station_id);
    const medicineId = alert.medicine_id !== null && alert.medicine_id !== undefined ? Number(alert.medicine_id) : null;
    const stillLow =
      medicineId !== null
        ? activeLowMedPairs.has(`${stationId}:${medicineId}`)
        : activeLowStationWithNullBatch.has(stationId);

    if (!stillLow) {
      await query('UPDATE alerts SET is_acknowledged = 1 WHERE alert_id = ?', [alert.alert_id]);
    }
  }

  // 2. Evaluate Near_Expiry (Usable rows with quantity > 0, expired or within NEAR_EXPIRY_DAYS)
  const usableRows = await query(
    `SELECT i.station_id, s.station_name, i.batch_id, b.batch_number, b.expiry_date,
            m.medicine_name
     FROM inventory i
     JOIN stations s ON s.station_id = i.station_id
     JOIN medicine_batches b ON b.batch_id = i.batch_id
     JOIN medicines m ON m.medicine_id = b.medicine_id
     WHERE i.condition_status = 'Usable'
       AND i.quantity > 0
       AND s.status = 'Active'`
  );

  const activeNearExpiryKeys = new Set();

  for (const row of usableRows) {
    const expiryDate = formatDateOnly(row.expiry_date);
    const { daysToExpiry, isExpired, isNearExpiry } = batchFlags(expiryDate, env.NEAR_EXPIRY_DAYS);

    if (!isExpired && !isNearExpiry) {
      continue;
    }

    const stationId = Number(row.station_id);
    const batchId = Number(row.batch_id);
    activeNearExpiryKeys.add(`${stationId}:${batchId}`);

    const severity = isExpired || daysToExpiry <= 7 ? 'Critical' : 'Warning';
    const message = isExpired
      ? `${row.medicine_name} batch ${row.batch_number} at ${row.station_name} has EXPIRED (${expiryDate})`
      : `${row.medicine_name} batch ${row.batch_number} at ${row.station_name} expires on ${expiryDate}`;

    await createAlertIfNew({
      alertType: 'Near_Expiry',
      severity,
      message,
      stationId,
      batchId
    });
  }

  // Auto-clear Near_Expiry alerts whose condition no longer holds
  const openNearExpiryAlerts = await query(
    `SELECT alert_id, station_id, batch_id
     FROM alerts
     WHERE is_acknowledged = 0 AND alert_type = 'Near_Expiry'`
  );

  for (const alert of openNearExpiryAlerts) {
    const key = `${alert.station_id}:${alert.batch_id}`;
    if (!activeNearExpiryKeys.has(key)) {
      await query('UPDATE alerts SET is_acknowledged = 1 WHERE alert_id = ?', [alert.alert_id]);
    }
  }
}

export async function triggerEvaluation() {
  if (evaluating) {
    return;
  }
  evaluating = true;
  try {
    await evaluateStockAlerts();
  } catch (err) {
    console.error('[alertEvaluator] Evaluation failed:', err);
  } finally {
    evaluating = false;
  }
}

export function startAlertScheduler() {
  if (schedulerHandle) {
    return;
  }
  void triggerEvaluation();
  schedulerHandle = setInterval(() => {
    void triggerEvaluation();
  }, 60_000);
  if (typeof schedulerHandle.unref === 'function') {
    schedulerHandle.unref();
  }
}

export function stopAlertScheduler() {
  if (schedulerHandle) {
    clearInterval(schedulerHandle);
    schedulerHandle = null;
  }
}

export default {
  evaluateStockAlerts,
  triggerEvaluation,
  startAlertScheduler,
  stopAlertScheduler
};
