import { query } from '../db/pool.js';
import env from '../config/env.js';
import { resolveStationScope } from '../middleware/roles.js';
import { batchFlags, usableAvailable, stockStatus } from '../utils/stock.js';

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
    `SELECT i.inventory_id, i.station_id, s.station_name,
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

export default {
  mapInventoryRow,
  listInventory
};
