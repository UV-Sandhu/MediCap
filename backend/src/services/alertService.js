import { query } from '../db/pool.js';
import { resolveStationScope } from '../middleware/roles.js';
import { forbidden, notFound } from '../utils/errors.js';

export function mapAlert(row) {
  return {
    alertId: Number(row.alert_id),
    alertType: row.alert_type,
    severity: row.severity,
    message: row.message,
    stationId: row.station_id !== null && row.station_id !== undefined ? Number(row.station_id) : null,
    stationName: row.station_name ?? null,
    batchId: row.batch_id !== null && row.batch_id !== undefined ? Number(row.batch_id) : null,
    transferId: row.transfer_id !== null && row.transfer_id !== undefined ? Number(row.transfer_id) : null,
    shipmentId: row.shipment_id !== null && row.shipment_id !== undefined ? Number(row.shipment_id) : null,
    isAcknowledged: Boolean(row.is_acknowledged),
    createdAt:
      row.created_at instanceof Date
        ? row.created_at.toISOString()
        : new Date(row.created_at).toISOString()
  };
}

export async function createAlertIfNew({
  alertType,
  severity,
  message,
  stationId = null,
  batchId = null,
  transferId = null,
  shipmentId = null,
  temperatureLogId = null
}) {
  const existing = await query(
    `SELECT alert_id FROM alerts
     WHERE is_acknowledged = 0
       AND alert_type = ?
       AND station_id <=> ?
       AND batch_id <=> ?
       AND transfer_id <=> ?
       AND shipment_id <=> ?
     LIMIT 1`,
    [alertType, stationId, batchId, transferId, shipmentId]
  );

  if (existing.length > 0) {
    return null;
  }

  const result = await query(
    `INSERT INTO alerts (
       alert_type, severity, message, station_id, batch_id,
       transfer_id, shipment_id, temperature_log_id, is_acknowledged, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, UTC_TIMESTAMP())`,
    [
      alertType,
      severity,
      message,
      stationId,
      batchId,
      transferId,
      shipmentId,
      temperatureLogId
    ]
  );

  const rows = await query(
    `SELECT a.alert_id, a.alert_type, a.severity, a.message,
            a.station_id, s.station_name, a.batch_id, a.transfer_id,
            a.shipment_id, a.is_acknowledged, a.created_at
     FROM alerts a
     LEFT JOIN stations s ON s.station_id = a.station_id
     WHERE a.alert_id = ?`,
    [result.insertId]
  );

  return rows.length > 0 ? mapAlert(rows[0]) : null;
}

function buildScopeCondition(scopedStationId, conditions, params) {
  if (scopedStationId !== null) {
    conditions.push(
      `(a.station_id = ? OR EXISTS (
        SELECT 1 FROM shipment_stops ss
        WHERE ss.shipment_id = a.shipment_id AND ss.station_id = ?
      ))`
    );
    params.push(scopedStationId, scopedStationId);
  }
}

export async function listAlerts(user, { status = 'open', type, severity, stationId } = {}) {
  const scopedStationId = resolveStationScope(user, stationId);

  const conditions = [];
  const params = [];

  buildScopeCondition(scopedStationId, conditions, params);

  if (status !== 'all') {
    conditions.push('a.is_acknowledged = 0');
  }

  if (type) {
    conditions.push('a.alert_type = ?');
    params.push(type);
  }

  if (severity) {
    conditions.push('a.severity = ?');
    params.push(severity);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const rows = await query(
    `SELECT a.alert_id, a.alert_type, a.severity, a.message,
            a.station_id, s.station_name, a.batch_id, a.transfer_id,
            a.shipment_id, a.is_acknowledged, a.created_at
     FROM alerts a
     LEFT JOIN stations s ON s.station_id = a.station_id
     ${whereClause}
     ORDER BY a.created_at DESC, a.alert_id DESC`,
    params
  );

  return rows.map(mapAlert);
}

export async function countAlerts(user, { stationId } = {}) {
  const scopedStationId = resolveStationScope(user, stationId);

  const conditions = ['a.is_acknowledged = 0'];
  const params = [];

  buildScopeCondition(scopedStationId, conditions, params);

  const whereClause = `WHERE ${conditions.join(' AND ')}`;

  const [row] = await query(
    `SELECT COUNT(*) AS open_count,
            COALESCE(SUM(CASE WHEN a.severity = 'Critical' THEN 1 ELSE 0 END), 0) AS critical_count
     FROM alerts a
     ${whereClause}`,
    params
  );

  return {
    open: Number(row?.open_count ?? 0),
    critical: Number(row?.critical_count ?? 0)
  };
}

export async function acknowledge(user, alertId) {
  const rows = await query(
    `SELECT a.alert_id, a.alert_type, a.severity, a.message,
            a.station_id, s.station_name, a.batch_id, a.transfer_id,
            a.shipment_id, a.is_acknowledged, a.created_at
     FROM alerts a
     LEFT JOIN stations s ON s.station_id = a.station_id
     WHERE a.alert_id = ?`,
    [alertId]
  );

  if (!rows || rows.length === 0) {
    throw notFound('Alert not found');
  }

  const alertRow = rows[0];

  if (user.role === 'Operator') {
    let allowed =
      alertRow.station_id !== null &&
      Number(alertRow.station_id) === Number(user.stationId);

    if (!allowed && alertRow.shipment_id !== null) {
      const stopRows = await query(
        `SELECT stop_id FROM shipment_stops
         WHERE shipment_id = ? AND station_id = ?
         LIMIT 1`,
        [alertRow.shipment_id, user.stationId]
      );
      allowed = stopRows.length > 0;
    }

    if (!allowed) {
      throw forbidden('Forbidden: alert belongs to another station');
    }
  }

  await query('UPDATE alerts SET is_acknowledged = 1 WHERE alert_id = ?', [alertId]);

  const updated = await query(
    `SELECT a.alert_id, a.alert_type, a.severity, a.message,
            a.station_id, s.station_name, a.batch_id, a.transfer_id,
            a.shipment_id, a.is_acknowledged, a.created_at
     FROM alerts a
     LEFT JOIN stations s ON s.station_id = a.station_id
     WHERE a.alert_id = ?`,
    [alertId]
  );

  return mapAlert(updated[0]);
}

export async function acknowledgeByTransfer(transferId) {
  await query(
    `UPDATE alerts
     SET is_acknowledged = 1
     WHERE transfer_id = ? AND is_acknowledged = 0`,
    [transferId]
  );
}

export default {
  mapAlert,
  createAlertIfNew,
  listAlerts,
  countAlerts,
  acknowledge,
  acknowledgeByTransfer
};
