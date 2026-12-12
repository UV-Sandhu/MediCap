import { query, withTransaction } from '../db/pool.js';
import env from '../config/env.js';
import { assertStationAccess, resolveStationScope } from '../middleware/roles.js';
import { badRequest, conflict, notFound } from '../utils/errors.js';
import { batchFlags, usableAvailable, stockStatus } from '../utils/stock.js';
import { writeLedger } from './ledger.js';
import { triggerEvaluation } from './alertEvaluator.js';

function formatDateOnly(val) {
  if (val instanceof Date) {
    return val.toISOString().slice(0, 10);
  }
  return String(val).slice(0, 10);
}

export function mapInventoryRow(row) {
  const expiryDate = formatDateOnly(row.expiry_date);
  const { daysToExpiry, isExpired, isNearExpiry } = batchFlags(expiryDate, env.NEAR_EXPIRY_DAYS);

  const quantity = Number(row.quantity);
  const reservedQuantity = Number(row.reserved_quantity);
  const minimumStock =
    row.minimum_stock !== null && row.minimum_stock !== undefined
      ? Number(row.minimum_stock)
      : null;
  const usableTotal = Number(row.usable_total ?? 0);
  const isLow = minimumStock !== null && usableTotal < minimumStock;

  return {
    inventoryId: Number(row.inventory_id),
    stationId: Number(row.station_id),
    stationName: row.station_name,
    batchId: Number(row.batch_id),
    batchNumber: row.batch_number,
    medicineId: Number(row.medicine_id),
    medicineName: row.medicine_name,
    category: row.category,
    storageTypeName: row.storage_type_name,
    conditionStatus: row.condition_status,
    quantity,
    reservedQuantity,
    usableAvailable: usableAvailable({
      conditionStatus: row.condition_status,
      quantity,
      reservedQuantity,
      isExpired
    }),
    expiryDate,
    daysToExpiry,
    stockStatus: stockStatus({
      conditionStatus: row.condition_status,
      isExpired,
      isNearExpiry,
      isLow
    }),
    minimumStock
  };
}

const INVENTORY_SELECT = `
  SELECT i.inventory_id, i.station_id, s.station_name,
         i.batch_id, b.batch_number, b.expiry_date,
         m.medicine_id, m.medicine_name, m.category,
         st.type_name AS storage_type_name,
         i.condition_status, i.quantity, i.reserved_quantity,
         sms.minimum_stock,
         COALESCE(ut.usable_total, 0) AS usable_total
  FROM inventory i
  JOIN stations s ON s.station_id = i.station_id
  JOIN medicine_batches b ON b.batch_id = i.batch_id
  JOIN medicines m ON m.medicine_id = b.medicine_id
  JOIN storage_types st ON st.storage_type_id = m.storage_type_id
  LEFT JOIN station_medicine_settings sms
    ON sms.station_id = i.station_id AND sms.medicine_id = m.medicine_id
  LEFT JOIN (
    SELECT i2.station_id, b2.medicine_id,
           SUM(i2.quantity - i2.reserved_quantity) AS usable_total
    FROM inventory i2
    JOIN medicine_batches b2 ON b2.batch_id = i2.batch_id
    WHERE i2.condition_status = 'Usable' AND b2.expiry_date >= CURDATE()
    GROUP BY i2.station_id, b2.medicine_id
  ) ut ON ut.station_id = i.station_id AND ut.medicine_id = m.medicine_id
`;

async function fetchInventoryRowById(conn, inventoryId) {
  const [rows] = await conn.query(
    `${INVENTORY_SELECT} WHERE i.inventory_id = ?`,
    [inventoryId]
  );
  if (!rows || rows.length === 0) {
    return null;
  }
  return mapInventoryRow(rows[0]);
}

async function ensureStationActiveAndBatchExists(conn, stationId, batchId) {
  const [stationRows] = await conn.query(
    'SELECT station_id, status FROM stations WHERE station_id = ? FOR UPDATE',
    [stationId]
  );
  if (!stationRows || stationRows.length === 0) {
    throw notFound('Station not found');
  }
  if (stationRows[0].status !== 'Active') {
    throw conflict('STATION_INACTIVE', 'Station is inactive');
  }

  const [batchRows] = await conn.query(
    'SELECT batch_id, expiry_date FROM medicine_batches WHERE batch_id = ?',
    [batchId]
  );
  if (!batchRows || batchRows.length === 0) {
    throw notFound('Batch not found');
  }

  return {
    station: stationRows[0],
    batch: batchRows[0]
  };
}

async function afterInventoryWrite() {
  await triggerEvaluation();
}

export async function listInventory(user, { stationId, medicineId, status, q } = {}) {
  const scopedStationId = resolveStationScope(user, stationId);

  const conditions = [];
  const params = [];

  if (scopedStationId !== null) {
    conditions.push('i.station_id = ?');
    params.push(scopedStationId);
  }

  if (medicineId !== undefined && medicineId !== null && medicineId !== '') {
    conditions.push('m.medicine_id = ?');
    params.push(Number(medicineId));
  }

  if (q && q.trim() !== '') {
    const pattern = `%${q.trim()}%`;
    conditions.push('(m.medicine_name LIKE ? OR b.batch_number LIKE ? OR m.category LIKE ?)');
    params.push(pattern, pattern, pattern);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const rows = await query(
    `${INVENTORY_SELECT}
     ${whereClause}
     ORDER BY i.station_id ASC, m.medicine_name ASC, b.expiry_date ASC`,
    params
  );

  let mapped = rows.map(mapInventoryRow);

  if (status) {
    mapped = mapped.filter((row) => row.stockStatus === status);
  }

  return mapped;
}

export async function receiveStock(user, { stationId, batchId, quantity, notes = null }) {
  assertStationAccess(user, stationId);

  const row = await withTransaction(async (conn) => {
    const { batch } = await ensureStationActiveAndBatchExists(conn, stationId, batchId);

    const expiryDate = formatDateOnly(batch.expiry_date);
    if (batchFlags(expiryDate, env.NEAR_EXPIRY_DAYS).isExpired) {
      throw badRequest('Cannot receive an expired batch');
    }

    const [existingRows] = await conn.query(
      `SELECT inventory_id, quantity, reserved_quantity
       FROM inventory
       WHERE station_id = ? AND batch_id = ? AND condition_status = 'Usable'
       FOR UPDATE`,
      [stationId, batchId]
    );

    let inventoryId;
    if (existingRows.length > 0) {
      inventoryId = existingRows[0].inventory_id;
      await conn.query(
        'UPDATE inventory SET quantity = quantity + ? WHERE inventory_id = ?',
        [quantity, inventoryId]
      );
    } else {
      const [insertRes] = await conn.query(
        `INSERT INTO inventory (station_id, batch_id, condition_status, quantity, reserved_quantity)
         VALUES (?, ?, 'Usable', ?, 0)`,
        [stationId, batchId, quantity]
      );
      inventoryId = insertRes.insertId;
    }

    await writeLedger(conn, {
      stationId,
      batchId,
      conditionStatus: 'Usable',
      transactionType: 'Receive',
      quantityChange: quantity,
      performedBy: user.userId,
      notes
    });

    return fetchInventoryRowById(conn, inventoryId);
  });

  await afterInventoryWrite();
  return row;
}

export async function adjustStock(user, { stationId, batchId, conditionStatus, delta, notes }) {
  assertStationAccess(user, stationId);

  const row = await withTransaction(async (conn) => {
    await ensureStationActiveAndBatchExists(conn, stationId, batchId);

    const [existingRows] = await conn.query(
      `SELECT inventory_id, quantity, reserved_quantity
       FROM inventory
       WHERE station_id = ? AND batch_id = ? AND condition_status = ?
       FOR UPDATE`,
      [stationId, batchId, conditionStatus]
    );

    const currentQty = existingRows.length > 0 ? Number(existingRows[0].quantity) : 0;
    const reservedQty = existingRows.length > 0 ? Number(existingRows[0].reserved_quantity) : 0;
    const newQty = currentQty + delta;

    if (newQty < 0 || (conditionStatus === 'Usable' && newQty < reservedQty)) {
      throw conflict('INSUFFICIENT_STOCK', 'Insufficient stock for adjustment');
    }

    let inventoryId;
    if (existingRows.length > 0) {
      inventoryId = existingRows[0].inventory_id;
      await conn.query(
        'UPDATE inventory SET quantity = ? WHERE inventory_id = ?',
        [newQty, inventoryId]
      );
    } else {
      const [insertRes] = await conn.query(
        `INSERT INTO inventory (station_id, batch_id, condition_status, quantity, reserved_quantity)
         VALUES (?, ?, ?, ?, 0)`,
        [stationId, batchId, conditionStatus, newQty]
      );
      inventoryId = insertRes.insertId;
    }

    await writeLedger(conn, {
      stationId,
      batchId,
      conditionStatus,
      transactionType: 'Adjust',
      quantityChange: delta,
      performedBy: user.userId,
      notes
    });

    return fetchInventoryRowById(conn, inventoryId);
  });

  await afterInventoryWrite();
  return row;
}

export async function changeCondition(user, { stationId, batchId, from, to, quantity, notes = null }) {
  assertStationAccess(user, stationId);

  if (from === to) {
    throw badRequest('Source and target condition statuses must differ');
  }

  const result = await withTransaction(async (conn) => {
    await ensureStationActiveAndBatchExists(conn, stationId, batchId);

    const [lockedRows] = await conn.query(
      `SELECT inventory_id, condition_status, quantity, reserved_quantity
       FROM inventory
       WHERE station_id = ? AND batch_id = ? AND condition_status IN (?, ?)
       ORDER BY inventory_id ASC
       FOR UPDATE`,
      [stationId, batchId, from, to]
    );

    const fromExisting = lockedRows.find((r) => r.condition_status === from);
    const toExisting = lockedRows.find((r) => r.condition_status === to);

    const availableInFrom = fromExisting
      ? from === 'Usable'
        ? Number(fromExisting.quantity) - Number(fromExisting.reserved_quantity)
        : Number(fromExisting.quantity)
      : 0;

    if (quantity > availableInFrom) {
      throw conflict('INSUFFICIENT_STOCK', `Insufficient ${from} stock to move`);
    }

    const fromId = fromExisting.inventory_id;
    await conn.query(
      'UPDATE inventory SET quantity = quantity - ? WHERE inventory_id = ?',
      [quantity, fromId]
    );

    let toId;
    if (toExisting) {
      toId = toExisting.inventory_id;
      await conn.query(
        'UPDATE inventory SET quantity = quantity + ? WHERE inventory_id = ?',
        [quantity, toId]
      );
    } else {
      const [insertRes] = await conn.query(
        `INSERT INTO inventory (station_id, batch_id, condition_status, quantity, reserved_quantity)
         VALUES (?, ?, ?, ?, 0)`,
        [stationId, batchId, to, quantity]
      );
      toId = insertRes.insertId;
    }

    await writeLedger(conn, {
      stationId,
      batchId,
      conditionStatus: from,
      transactionType: 'Condition_Change',
      quantityChange: -quantity,
      performedBy: user.userId,
      notes
    });

    await writeLedger(conn, {
      stationId,
      batchId,
      conditionStatus: to,
      transactionType: 'Condition_Change',
      quantityChange: quantity,
      performedBy: user.userId,
      notes
    });

    const fromRow = await fetchInventoryRowById(conn, fromId);
    const toRow = await fetchInventoryRowById(conn, toId);

    return {
      from: fromRow,
      to: toRow
    };
  });

  await afterInventoryWrite();
  return result;
}

export async function listSettings(user, { stationId } = {}) {
  const scopedStationId = resolveStationScope(user, stationId);

  const params = [];
  let whereClause = '';
  if (scopedStationId !== null) {
    whereClause = 'WHERE sms.station_id = ?';
    params.push(scopedStationId);
  }

  const rows = await query(
    `SELECT sms.station_id, sms.medicine_id, m.medicine_name, sms.minimum_stock
     FROM station_medicine_settings sms
     JOIN medicines m ON m.medicine_id = sms.medicine_id
     ${whereClause}
     ORDER BY sms.station_id ASC, m.medicine_name ASC`,
    params
  );

  return rows.map((row) => ({
    stationId: Number(row.station_id),
    medicineId: Number(row.medicine_id),
    medicineName: row.medicine_name,
    minimumStock: Number(row.minimum_stock)
  }));
}

export async function upsertSetting(user, { stationId, medicineId, minimumStock }) {
  assertStationAccess(user, stationId);

  const stationRows = await query(
    'SELECT station_id, status FROM stations WHERE station_id = ?',
    [stationId]
  );
  if (!stationRows || stationRows.length === 0) {
    throw notFound('Station not found');
  }
  if (stationRows[0].status !== 'Active') {
    throw conflict('STATION_INACTIVE', 'Station is inactive');
  }

  const medRows = await query(
    'SELECT medicine_id, medicine_name FROM medicines WHERE medicine_id = ?',
    [medicineId]
  );
  if (!medRows || medRows.length === 0) {
    throw notFound('Medicine not found');
  }

  await query(
    `INSERT INTO station_medicine_settings (station_id, medicine_id, minimum_stock)
     VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE minimum_stock = VALUES(minimum_stock)`,
    [stationId, medicineId, minimumStock]
  );

  await afterInventoryWrite();

  return {
    stationId: Number(stationId),
    medicineId: Number(medicineId),
    medicineName: medRows[0].medicine_name,
    minimumStock: Number(minimumStock)
  };
}

export async function listTransactions(user, { stationId, batchId, limit = 50 } = {}) {
  const scopedStationId = resolveStationScope(user, stationId);
  const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 200);

  const conditions = [];
  const params = [];

  if (scopedStationId !== null) {
    conditions.push('st.station_id = ?');
    params.push(scopedStationId);
  }

  if (batchId !== undefined && batchId !== null && batchId !== '') {
    conditions.push('st.batch_id = ?');
    params.push(Number(batchId));
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  params.push(safeLimit);

  const rows = await query(
    `SELECT st.transaction_id, st.station_id, s.station_name,
            st.batch_id, b.batch_number, m.medicine_name,
            st.condition_status, st.transaction_type, st.quantity_change,
            u.full_name AS performed_by_name,
            st.transfer_id, st.created_at, st.notes
     FROM stock_transactions st
     JOIN stations s ON s.station_id = st.station_id
     JOIN medicine_batches b ON b.batch_id = st.batch_id
     JOIN medicines m ON m.medicine_id = b.medicine_id
     JOIN users u ON u.user_id = st.performed_by
     ${whereClause}
     ORDER BY st.created_at DESC, st.transaction_id DESC
     LIMIT ?`,
    params
  );

  return rows.map((row) => ({
    transactionId: Number(row.transaction_id),
    stationId: Number(row.station_id),
    stationName: row.station_name,
    batchId: Number(row.batch_id),
    batchNumber: row.batch_number,
    medicineName: row.medicine_name,
    conditionStatus: row.condition_status,
    transactionType: row.transaction_type,
    quantityChange: Number(row.quantity_change),
    performedByName: row.performed_by_name,
    transferId: row.transfer_id !== null && row.transfer_id !== undefined ? Number(row.transfer_id) : null,
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : new Date(row.created_at).toISOString(),
    notes: row.notes ?? null
  }));
}

export default {
  mapInventoryRow,
  listInventory,
  receiveStock,
  adjustStock,
  changeCondition,
  listSettings,
  upsertSetting,
  listTransactions
};
