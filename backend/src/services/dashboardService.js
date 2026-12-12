import { query } from '../db/pool.js';
import env from '../config/env.js';
import { resolveStationScope } from '../middleware/roles.js';
import { notFound } from '../utils/errors.js';
import { listInventory } from './inventoryService.js';
import { listAlerts, countAlerts } from './alertService.js';

export async function getDashboardSummary(user, { stationId } = {}) {
  const scopedStationId = resolveStationScope(user, stationId);

  let scopeLabel = 'All stations';
  if (scopedStationId !== null) {
    const stationRows = await query(
      'SELECT station_name FROM stations WHERE station_id = ?',
      [scopedStationId]
    );
    if (!stationRows || stationRows.length === 0) {
      throw notFound('Station not found');
    }
    scopeLabel = stationRows[0].station_name;
  }

  const inventoryRows = await listInventory(user, { stationId: scopedStationId ?? undefined });

  const medicineIdsWithStock = new Set();
  const nearExpiryBatchIds = new Set();
  let unitsAvailable = 0;

  for (const row of inventoryRows) {
    if (row.usableAvailable > 0) {
      medicineIdsWithStock.add(row.medicineId);
      unitsAvailable += row.usableAvailable;
    }
    if (
      row.conditionStatus === 'Usable' &&
      row.quantity > 0 &&
      row.daysToExpiry >= 0 &&
      row.daysToExpiry <= env.NEAR_EXPIRY_DAYS
    ) {
      nearExpiryBatchIds.add(row.batchId);
    }
  }

  // Rule 2 low-stock count limited to scope
  const lowParams = [];
  let lowWhere = '';
  if (scopedStationId !== null) {
    lowWhere = 'WHERE st.station_id = ?';
    lowParams.push(scopedStationId);
  }

  const lowRows = await query(
    `SELECT st.station_id, st.medicine_id, st.minimum_stock,
       COALESCE(SUM(CASE WHEN i.condition_status = 'Usable' AND b.expiry_date >= CURDATE()
                         THEN i.quantity - i.reserved_quantity END), 0) AS usable
     FROM station_medicine_settings st
     JOIN stations s ON s.station_id = st.station_id
     JOIN medicines m ON m.medicine_id = st.medicine_id
     LEFT JOIN medicine_batches b ON b.medicine_id = st.medicine_id
     LEFT JOIN inventory i ON i.batch_id = b.batch_id AND i.station_id = st.station_id
     ${lowWhere}
     GROUP BY st.station_id, st.medicine_id, st.minimum_stock
     HAVING usable < st.minimum_stock`,
    lowParams
  );
  const lowStockItems = lowRows.length;

  const [{ open: openAlertCount }, openAlerts] = await Promise.all([
    countAlerts(user, { stationId: scopedStationId ?? undefined }),
    listAlerts(user, { status: 'open', stationId: scopedStationId ?? undefined })
  ]);

  const severityOrder = { Critical: 0, Warning: 1 };
  const criticalAlerts = openAlerts
    .filter((a) => a.severity === 'Critical' || a.severity === 'Warning')
    .sort((a, b) => {
      const sDiff = severityOrder[a.severity] - severityOrder[b.severity];
      if (sDiff !== 0) return sDiff;
      return 0; // listAlerts already orders newest first
    })
    .slice(0, 4);

  // TODO (BE20): replace with activeTransferCount and activeTransfers from transferService
  const activeTransferCount = 0;
  const activeTransfers = [];

  return {
    scope: {
      stationId: scopedStationId,
      label: scopeLabel
    },
    medicineTypes: medicineIdsWithStock.size,
    unitsAvailable,
    lowStockItems,
    nearExpiryBatches: nearExpiryBatchIds.size,
    nearExpiryDays: env.NEAR_EXPIRY_DAYS,
    activeTransferCount,
    activeTransfers,
    openAlertCount,
    criticalAlerts,
    generatedAt: new Date().toISOString()
  };
}

export default {
  getDashboardSummary
};
