import { query, withTransaction } from '../db/pool.js';
import { resolveStationScope } from '../middleware/roles.js';
import { badRequest, conflict, forbidden, notFound } from '../utils/errors.js';
import { daysUntil } from '../utils/stock.js';
import { parseTransferRef } from '../utils/transferStatus.js';
import { getShipmentSummaries } from './shipmentQueries.js';
import { createAlertIfNew } from './alertService.js';

function toIsoOrNull(val) {
  if (val === null || val === undefined) return null;
  return val instanceof Date ? val.toISOString() : new Date(val).toISOString();
}

const TRANSFER_SUMMARY_SELECT = `
  SELECT t.transfer_id, t.source_station_id, ss.station_name AS source_station_name,
         t.destination_station_id, ds.station_name AS destination_station_name,
         t.status, t.request_date, t.dispatch_date, t.receive_date,
         t.shipment_id, dest_stop.planned_arrival AS eta_at,
         u_req.full_name AS requested_by_name,
         u_app.full_name AS approved_by_name,
         (SELECT COUNT(*) FROM transfer_items ti WHERE ti.transfer_id = t.transfer_id) AS item_count,
         (SELECT COALESCE(SUM(ti.quantity), 0) FROM transfer_items ti WHERE ti.transfer_id = t.transfer_id) AS total_units
  FROM transfers t
  JOIN stations ss ON ss.station_id = t.source_station_id
  JOIN stations ds ON ds.station_id = t.destination_station_id
  JOIN users u_req ON u_req.user_id = t.requested_by
  LEFT JOIN users u_app ON u_app.user_id = t.approved_by
  LEFT JOIN shipment_stops dest_stop
    ON dest_stop.shipment_id = t.shipment_id
   AND dest_stop.station_id = t.destination_station_id
`;

export function mapSummary(row, viewerStationId = null) {
  const transferId = Number(row.transfer_id);
  const sourceStationId = Number(row.source_station_id);
  const destinationStationId = Number(row.destination_station_id);

  let direction = null;
  if (viewerStationId !== null && viewerStationId !== undefined) {
    const v = Number(viewerStationId);
    if (destinationStationId === v) {
      direction = 'Inbound';
    } else if (sourceStationId === v) {
      direction = 'Outbound';
    }
  }

  return {
    transferId,
    code: `TR-${1000 + transferId}`,
    sourceStationId,
    sourceStationName: row.source_station_name,
    destinationStationId,
    destinationStationName: row.destination_station_name,
    status: row.status,
    direction,
    requestedAt: toIsoOrNull(row.request_date),
    dispatchedAt: toIsoOrNull(row.dispatch_date),
    receivedAt: toIsoOrNull(row.receive_date),
    shipmentId: row.shipment_id !== null && row.shipment_id !== undefined ? Number(row.shipment_id) : null,
    etaAt: toIsoOrNull(row.eta_at),
    itemCount: Number(row.item_count ?? 0),
    totalUnits: Number(row.total_units ?? 0)
  };
}

export async function listTransfers(user, { status, active, direction, stationId, q } = {}) {
  const viewerStationId = resolveStationScope(user, stationId);

  const conditions = [];
  const params = [];

  if (viewerStationId !== null) {
    conditions.push('(t.source_station_id = ? OR t.destination_station_id = ?)');
    params.push(viewerStationId, viewerStationId);
  }

  if (status) {
    conditions.push('t.status = ?');
    params.push(status);
  }

  if (active === true || active === 'true') {
    conditions.push("t.status IN ('Requested', 'Approved', 'Dispatched', 'In Transit')");
  }

  if (q !== undefined && q !== null && String(q).trim() !== '') {
    const refId = parseTransferRef(q);
    if (refId === null) {
      return [];
    }
    conditions.push('t.transfer_id = ?');
    params.push(refId);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const rows = await query(
    `${TRANSFER_SUMMARY_SELECT}
     ${whereClause}
     ORDER BY t.request_date DESC, t.transfer_id DESC`,
    params
  );

  let summaries = rows.map((row) => mapSummary(row, viewerStationId));

  if (direction) {
    summaries = summaries.filter((t) => t.direction === direction);
  }

  return summaries;
}

export async function getTransferDetail(user, ref) {
  const transferId = parseTransferRef(ref);
  if (transferId === null) {
    throw notFound('Transfer not found');
  }

  const rows = await query(
    `${TRANSFER_SUMMARY_SELECT}
     WHERE t.transfer_id = ?`,
    [transferId]
  );

  if (!rows || rows.length === 0) {
    throw notFound('Transfer not found');
  }

  const row = rows[0];

  if (user.role === 'Operator') {
    const ownStation = Number(user.stationId);
    if (
      Number(row.source_station_id) !== ownStation &&
      Number(row.destination_station_id) !== ownStation
    ) {
      throw forbidden('Forbidden: transfer is outside your station');
    }
  }

  const viewerStationId = user.role === 'Operator' ? user.stationId : null;
  const summary = mapSummary(row, viewerStationId);

  const [itemRows, historyRows, shipmentMap] = await Promise.all([
    query(
      `SELECT ti.transfer_item_id, ti.batch_id, b.batch_number,
              m.medicine_name, st.type_name AS storage_type_name, ti.quantity
       FROM transfer_items ti
       JOIN medicine_batches b ON b.batch_id = ti.batch_id
       JOIN medicines m ON m.medicine_id = b.medicine_id
       JOIN storage_types st ON st.storage_type_id = m.storage_type_id
       WHERE ti.transfer_id = ?
       ORDER BY ti.transfer_item_id ASC`,
      [transferId]
    ),
    query(
      `SELECT h.status, u.full_name AS changed_by_name, h.changed_at
       FROM transfer_status_history h
       JOIN users u ON u.user_id = h.changed_by
       WHERE h.transfer_id = ?
       ORDER BY h.changed_at ASC, h.history_id ASC`,
      [transferId]
    ),
    summary.shipmentId ? getShipmentSummaries([summary.shipmentId]) : Promise.resolve(new Map())
  ]);

  const items = itemRows.map((item) => ({
    transferItemId: Number(item.transfer_item_id),
    batchId: Number(item.batch_id),
    batchNumber: item.batch_number,
    medicineName: item.medicine_name,
    storageTypeName: item.storage_type_name,
    quantity: Number(item.quantity)
  }));

  const history = historyRows.map((h) => ({
    status: h.status,
    changedByName: h.changed_by_name,
    changedAt: toIsoOrNull(h.changed_at)
  }));

  return {
    ...summary,
    items,
    history,
    requestedByName: row.requested_by_name,
    approvedByName: row.approved_by_name ?? null,
    shipment: summary.shipmentId ? shipmentMap.get(summary.shipmentId) ?? null : null
  };
}

function shortStationName(name) {
  return String(name || '').split('-')[0].trim();
}

export async function usableAtStation(conn, stationId, batchId) {
  const [rows] = await conn.query(
    `SELECT i.inventory_id, i.quantity, i.reserved_quantity, b.expiry_date
     FROM inventory i
     JOIN medicine_batches b ON b.batch_id = i.batch_id
     WHERE i.station_id = ? AND i.batch_id = ? AND i.condition_status = 'Usable'
     FOR UPDATE`,
    [stationId, batchId]
  );

  if (!rows || rows.length === 0) {
    return 0;
  }

  const row = rows[0];
  const expiryStr =
    row.expiry_date instanceof Date
      ? row.expiry_date.toISOString().slice(0, 10)
      : String(row.expiry_date).slice(0, 10);

  if (daysUntil(expiryStr) < 0) {
    return 0;
  }

  return Math.max(0, Number(row.quantity) - Number(row.reserved_quantity));
}

export async function createTransfer(user, { sourceStationId, destinationStationId, items }) {
  let effectiveSourceId;
  if (user.role === 'Operator') {
    effectiveSourceId = Number(user.stationId);
  } else {
    if (sourceStationId === undefined || sourceStationId === null) {
      throw badRequest('sourceStationId is required');
    }
    effectiveSourceId = Number(sourceStationId);
  }

  const destId = Number(destinationStationId);
  if (effectiveSourceId === destId) {
    throw badRequest('Source and destination stations must differ');
  }

  const transferResult = await withTransaction(async (conn) => {
    const [stationRows] = await conn.query(
      'SELECT station_id, station_name, status FROM stations WHERE station_id IN (?, ?)',
      [effectiveSourceId, destId]
    );

    const srcStation = stationRows.find((s) => Number(s.station_id) === effectiveSourceId);
    const destStation = stationRows.find((s) => Number(s.station_id) === destId);

    if (!srcStation || srcStation.status !== 'Active') {
      throw badRequest('Source station must exist and be Active');
    }
    if (!destStation || destStation.status !== 'Active') {
      throw badRequest('Destination station must exist and be Active');
    }

    // Lock and check usable availability in deterministic batch order
    const sortedItems = [...items].sort((a, b) => a.batchId - b.batchId);
    const shortfalls = [];

    for (const item of sortedItems) {
      const available = await usableAtStation(conn, effectiveSourceId, item.batchId);
      if (available < item.quantity) {
        shortfalls.push({
          batchId: item.batchId,
          requested: item.quantity,
          available
        });
      }
    }

    if (shortfalls.length > 0) {
      // Restore original item order in details for clarity
      const byBatch = new Map(shortfalls.map((s) => [s.batchId, s]));
      const orderedShortfalls = items
        .map((it) => byBatch.get(it.batchId))
        .filter(Boolean);
      throw conflict('INSUFFICIENT_STOCK', 'Insufficient usable stock for transfer', orderedShortfalls);
    }

    const [insRes] = await conn.query(
      `INSERT INTO transfers
         (source_station_id, destination_station_id, requested_by, status, request_date)
       VALUES (?, ?, ?, 'Requested', UTC_TIMESTAMP())`,
      [effectiveSourceId, destId, user.userId]
    );
    const transferId = insRes.insertId;

    for (const item of items) {
      await conn.query(
        'INSERT INTO transfer_items (transfer_id, batch_id, quantity) VALUES (?, ?, ?)',
        [transferId, item.batchId, item.quantity]
      );
    }

    await conn.query(
      `INSERT INTO transfer_status_history (transfer_id, status, changed_by, changed_at)
       VALUES (?, 'Requested', ?, UTC_TIMESTAMP())`,
      [transferId, user.userId]
    );

    return {
      transferId,
      sourceStationName: srcStation.station_name,
      destinationStationName: destStation.station_name
    };
  });

  const code = `TR-${1000 + transferResult.transferId}`;
  await createAlertIfNew({
    alertType: 'Pending_Transfer',
    severity: 'Info',
    message: `Transfer ${code} (${shortStationName(transferResult.sourceStationName)} to ${shortStationName(transferResult.destinationStationName)}) is waiting for approval`,
    stationId: effectiveSourceId,
    transferId: transferResult.transferId
  });

  return getTransferDetail(user, transferResult.transferId);
}

export async function listTransfersByShipment(user, shipmentId) {
  const viewerStationId = user && user.role === 'Operator' ? user.stationId : null;
  const rows = await query(
    `${TRANSFER_SUMMARY_SELECT}
     WHERE t.shipment_id = ?
     ORDER BY t.transfer_id ASC`,
    [Number(shipmentId)]
  );
  return rows.map((row) => mapSummary(row, viewerStationId));
}

export default {
  mapSummary,
  usableAtStation,
  listTransfers,
  listTransfersByShipment,
  getTransferDetail,
  createTransfer
};
