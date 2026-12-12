import { query } from '../db/pool.js';
import env from '../config/env.js';
import { toCamel } from '../utils/camel.js';
import { badRequest, notFound } from '../utils/errors.js';
import { batchFlags } from '../utils/stock.js';

export function mapMedicine(row) {
  return {
    medicineId: Number(row.medicine_id),
    medicineName: row.medicine_name,
    category: row.category,
    manufacturer: row.manufacturer,
    description: row.description ?? null,
    storageType: {
      storageTypeId: Number(row.storage_type_id),
      typeName: row.type_name,
      minTempC: Number(row.min_temp_c),
      maxTempC: Number(row.max_temp_c)
    },
    isTemperatureSensitive: row.type_name !== 'Ambient'
  };
}

function formatDateOnly(val) {
  if (val instanceof Date) {
    return val.toISOString().slice(0, 10);
  }
  return String(val).slice(0, 10);
}

export function mapBatch(row) {
  const manufacturingDate = formatDateOnly(row.manufacturing_date);
  const expiryDate = formatDateOnly(row.expiry_date);
  const flags = batchFlags(expiryDate, env.NEAR_EXPIRY_DAYS);

  return {
    batchId: Number(row.batch_id),
    medicineId: Number(row.medicine_id),
    medicineName: row.medicine_name,
    batchNumber: row.batch_number,
    manufacturingDate,
    expiryDate,
    ...flags
  };
}

export async function listStorageTypes() {
  const rows = await query(
    `SELECT storage_type_id, type_name, min_temp_c, max_temp_c
     FROM storage_types
     ORDER BY storage_type_id ASC`
  );
  return toCamel(rows);
}

async function ensureStorageTypeExists(storageTypeId) {
  const rows = await query(
    'SELECT storage_type_id FROM storage_types WHERE storage_type_id = ?',
    [storageTypeId]
  );
  if (!rows || rows.length === 0) {
    throw badRequest('Referenced storage type does not exist');
  }
}

export async function listMedicines({ q, category } = {}) {
  const conditions = [];
  const params = [];

  if (q && q.trim() !== '') {
    const pattern = `%${q.trim()}%`;
    conditions.push('(m.medicine_name LIKE ? OR m.category LIKE ? OR m.manufacturer LIKE ?)');
    params.push(pattern, pattern, pattern);
  }

  if (category && category.trim() !== '') {
    conditions.push('m.category = ?');
    params.push(category.trim());
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const rows = await query(
    `SELECT m.medicine_id, m.medicine_name, m.category, m.manufacturer, m.description,
            st.storage_type_id, st.type_name, st.min_temp_c, st.max_temp_c
     FROM medicines m
     JOIN storage_types st ON st.storage_type_id = m.storage_type_id
     ${whereClause}
     ORDER BY m.medicine_name ASC`,
    params
  );

  return rows.map(mapMedicine);
}

async function fetchMedicineRow(medicineId) {
  const rows = await query(
    `SELECT m.medicine_id, m.medicine_name, m.category, m.manufacturer, m.description,
            st.storage_type_id, st.type_name, st.min_temp_c, st.max_temp_c
     FROM medicines m
     JOIN storage_types st ON st.storage_type_id = m.storage_type_id
     WHERE m.medicine_id = ?`,
    [medicineId]
  );
  return rows && rows.length > 0 ? rows[0] : null;
}

export async function getMedicineById(medicineId) {
  const row = await fetchMedicineRow(medicineId);
  if (!row) {
    throw notFound('Medicine not found');
  }
  const batches = await listBatches({ medicineId });
  return {
    ...mapMedicine(row),
    batches
  };
}

export async function createMedicine({
  medicineName,
  category,
  manufacturer,
  description = null,
  storageTypeId
}) {
  await ensureStorageTypeExists(storageTypeId);

  const result = await query(
    `INSERT INTO medicines (medicine_name, category, manufacturer, description, storage_type_id)
     VALUES (?, ?, ?, ?, ?)`,
    [medicineName, category, manufacturer, description, storageTypeId]
  );

  const row = await fetchMedicineRow(result.insertId);
  return mapMedicine(row);
}

export async function updateMedicine(medicineId, updates) {
  const existing = await fetchMedicineRow(medicineId);
  if (!existing) {
    throw notFound('Medicine not found');
  }

  if (updates.storageTypeId !== undefined) {
    await ensureStorageTypeExists(updates.storageTypeId);
  }

  const fields = [];
  const params = [];

  if (updates.medicineName !== undefined) {
    fields.push('medicine_name = ?');
    params.push(updates.medicineName);
  }
  if (updates.category !== undefined) {
    fields.push('category = ?');
    params.push(updates.category);
  }
  if (updates.manufacturer !== undefined) {
    fields.push('manufacturer = ?');
    params.push(updates.manufacturer);
  }
  if (updates.description !== undefined) {
    fields.push('description = ?');
    params.push(updates.description);
  }
  if (updates.storageTypeId !== undefined) {
    fields.push('storage_type_id = ?');
    params.push(updates.storageTypeId);
  }

  if (fields.length > 0) {
    params.push(medicineId);
    await query(`UPDATE medicines SET ${fields.join(', ')} WHERE medicine_id = ?`, params);
  }

  const updated = await fetchMedicineRow(medicineId);
  return mapMedicine(updated);
}

export async function listBatches({ medicineId } = {}) {
  const params = [];
  let whereClause = '';
  if (medicineId !== undefined && medicineId !== null && medicineId !== '') {
    whereClause = 'WHERE b.medicine_id = ?';
    params.push(Number(medicineId));
  }

  const rows = await query(
    `SELECT b.batch_id, b.medicine_id, m.medicine_name, b.batch_number,
            b.manufacturing_date, b.expiry_date
     FROM medicine_batches b
     JOIN medicines m ON m.medicine_id = b.medicine_id
     ${whereClause}
     ORDER BY b.expiry_date ASC, b.batch_id ASC`,
    params
  );

  return rows.map(mapBatch);
}

async function fetchBatchRow(batchId) {
  const rows = await query(
    `SELECT b.batch_id, b.medicine_id, m.medicine_name, b.batch_number,
            b.manufacturing_date, b.expiry_date
     FROM medicine_batches b
     JOIN medicines m ON m.medicine_id = b.medicine_id
     WHERE b.batch_id = ?`,
    [batchId]
  );
  return rows && rows.length > 0 ? rows[0] : null;
}

export async function createBatch({
  medicineId,
  batchNumber,
  manufacturingDate,
  expiryDate
}) {
  if (expiryDate <= manufacturingDate) {
    throw badRequest('Expiry date must be strictly after manufacturing date');
  }

  const med = await fetchMedicineRow(medicineId);
  if (!med) {
    throw badRequest('Referenced medicine does not exist');
  }

  const result = await query(
    `INSERT INTO medicine_batches (medicine_id, batch_number, manufacturing_date, expiry_date)
     VALUES (?, ?, ?, ?)`,
    [medicineId, batchNumber, manufacturingDate, expiryDate]
  );

  const row = await fetchBatchRow(result.insertId);
  return mapBatch(row);
}

export default {
  mapMedicine,
  mapBatch,
  listStorageTypes,
  listMedicines,
  getMedicineById,
  createMedicine,
  updateMedicine,
  listBatches,
  createBatch
};
