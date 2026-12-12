import { query } from '../db/pool.js';

function toIsoOrNull(val) {
  if (val === null || val === undefined) return null;
  return val instanceof Date ? val.toISOString() : new Date(val).toISOString();
}

export async function getShipmentSummaries(ids) {
  const map = new Map();
  if (!ids || ids.length === 0) {
    return map;
  }

  const uniqueIds = [...new Set(ids.map(Number).filter((n) => Number.isInteger(n) && n > 0))];
  if (uniqueIds.length === 0) {
    return map;
  }

  const rows = await query(
    `SELECT sh.shipment_id, sh.status, sh.truck_id, tr.plate_number,
            sh.planned_departure, sh.started_at, sh.completed_at,
            (SELECT s1.station_name
             FROM shipment_stops ss1
             JOIN stations s1 ON s1.station_id = ss1.station_id
             WHERE ss1.shipment_id = sh.shipment_id
             ORDER BY ss1.stop_sequence ASC
             LIMIT 1) AS origin_station_name,
            (SELECT s2.station_name
             FROM shipment_stops ss2
             JOIN stations s2 ON s2.station_id = ss2.station_id
             WHERE ss2.shipment_id = sh.shipment_id
             ORDER BY ss2.stop_sequence DESC
             LIMIT 1) AS final_station_name,
            (SELECT COUNT(*)
             FROM shipment_stops ss3
             WHERE ss3.shipment_id = sh.shipment_id) AS stop_count,
            (SELECT COUNT(*)
             FROM shipment_stops ss4
             WHERE ss4.shipment_id = sh.shipment_id
               AND ss4.stop_status = 'Completed') AS completed_stop_count
     FROM shipments sh
     JOIN trucks tr ON tr.truck_id = sh.truck_id
     WHERE sh.shipment_id IN (?)`,
    [uniqueIds]
  );

  for (const row of rows) {
    const shipmentId = Number(row.shipment_id);
    const stopCount = Number(row.stop_count ?? 0);
    const completedCount = Number(row.completed_stop_count ?? 0);
    const progressPercent = stopCount > 0 ? Math.round((100 * completedCount) / stopCount) : 0;

    map.set(shipmentId, {
      shipmentId,
      status: row.status,
      truckId: Number(row.truck_id),
      plateNumber: row.plate_number,
      plannedDeparture: toIsoOrNull(row.planned_departure),
      startedAt: toIsoOrNull(row.started_at),
      completedAt: toIsoOrNull(row.completed_at),
      originStationName: row.origin_station_name ?? '',
      finalStationName: row.final_station_name ?? '',
      stopCount,
      progressPercent
    });
  }

  return map;
}

export default {
  getShipmentSummaries
};
