import { query } from '../db/pool.js';
import { forbidden, notFound } from '../utils/errors.js';
import { getShipmentSummaries } from './shipmentQueries.js';
import { listTransfersByShipment } from './transferService.js';
import { loadCargo } from '../weather/temperatureMonitor.js';

function toIsoOrNull(val) {
  if (val === null || val === undefined) return null;
  return val instanceof Date ? val.toISOString() : new Date(val).toISOString();
}

function mapTruck(row, activeShipmentId = null) {
  return {
    truckId: Number(row.truck_id),
    plateNumber: row.plate_number,
    capacityUnits: Number(row.capacity_units),
    hasRefrigeration: Boolean(row.has_refrigeration),
    status: row.status,
    homeStationId: Number(row.home_station_id),
    homeStationName: row.home_station_name,
    latitude: Number(row.current_latitude),
    longitude: Number(row.current_longitude),
    shipmentId: activeShipmentId !== null && activeShipmentId !== undefined ? Number(activeShipmentId) : null
  };
}

/**
 * Lists shipments as Contract ShipmentSummary[], scoped for Operators to
 * shipments that have a stop at their station.
 *
 * @param {object} user
 * @param {{ status?: string }} [filters]
 * @returns {Promise<Array<object>>}
 */
export async function listShipments(user, { status } = {}) {
  const conditions = [];
  const params = [];

  if (user && user.role === 'Operator') {
    conditions.push(
      'EXISTS (SELECT 1 FROM shipment_stops ss WHERE ss.shipment_id = sh.shipment_id AND ss.station_id = ?)'
    );
    params.push(Number(user.stationId));
  }

  if (status) {
    conditions.push('sh.status = ?');
    params.push(status);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const rows = await query(
    `SELECT sh.shipment_id
     FROM shipments sh
     ${whereClause}
     ORDER BY sh.shipment_id DESC`,
    params
  );

  if (rows.length === 0) {
    return [];
  }

  const ids = rows.map((r) => Number(r.shipment_id));
  const summaryMap = await getShipmentSummaries(ids);

  return ids.map((id) => summaryMap.get(id)).filter(Boolean);
}

/**
 * Returns full Contract ShipmentDetail for one shipment.
 * Operators may view a shipment only if it has a stop at their station (403 otherwise).
 *
 * @param {object} user
 * @param {number|string} id
 * @returns {Promise<object>}
 */
export async function getShipmentDetail(user, id) {
  const shipmentId = Number(id);
  if (!Number.isInteger(shipmentId) || shipmentId <= 0) {
    throw notFound('Shipment not found');
  }

  const summaryMap = await getShipmentSummaries([shipmentId]);
  const summary = summaryMap.get(shipmentId);
  if (!summary) {
    throw notFound(`Shipment ${shipmentId} not found`);
  }

  const stopRows = await query(
    `SELECT ss.stop_id, ss.stop_sequence, ss.station_id, s.station_name,
            s.latitude, s.longitude, ss.planned_arrival, ss.actual_arrival,
            ss.actual_departure, ss.stop_status
     FROM shipment_stops ss
     JOIN stations s ON s.station_id = ss.station_id
     WHERE ss.shipment_id = ?
     ORDER BY ss.stop_sequence ASC`,
    [shipmentId]
  );

  if (user && user.role === 'Operator') {
    const hasOwnStop = stopRows.some((s) => Number(s.station_id) === Number(user.stationId));
    if (!hasOwnStop) {
      throw forbidden('Forbidden: shipment does not stop at your station');
    }
  }

  const [truckRows, transfers, cargo, tempRows] = await Promise.all([
    query(
      `SELECT t.truck_id, t.plate_number, t.capacity_units, t.has_refrigeration,
              t.status, t.home_station_id, s.station_name AS home_station_name,
              t.current_latitude, t.current_longitude
       FROM trucks t
       JOIN stations s ON s.station_id = t.home_station_id
       WHERE t.truck_id = ?`,
      [summary.truckId]
    ),
    listTransfersByShipment(user, shipmentId),
    loadCargo(shipmentId),
    query(
      `SELECT tl.log_id, tl.station_id, tl.shipment_id, tl.batch_id,
              tl.temperature_c, tl.source, tl.recorded_at,
              st.min_temp_c, st.max_temp_c
       FROM temperature_logs tl
       LEFT JOIN medicine_batches mb ON tl.batch_id = mb.batch_id
       LEFT JOIN medicines m ON mb.medicine_id = m.medicine_id
       LEFT JOIN storage_types st ON m.storage_type_id = st.storage_type_id
       WHERE tl.shipment_id = ?
       ORDER BY tl.recorded_at DESC, tl.log_id DESC
       LIMIT 1`,
      [shipmentId]
    )
  ]);

  const activeShipmentId =
    summary.status === 'Completed' || summary.status === 'Cancelled' ? null : shipmentId;
  const truck = truckRows.length > 0 ? mapTruck(truckRows[0], activeShipmentId) : null;

  const stops = stopRows.map((s, idx) => {
    let role = 'INTERMEDIATE';
    if (idx === 0) {
      role = 'ORIGIN';
    } else if (idx === stopRows.length - 1) {
      role = 'FINAL';
    }

    const stationId = Number(s.station_id);
    const deliveries = transfers
      .filter((t) => Number(t.destinationStationId) === stationId)
      .map((t) => ({
        transferId: t.transferId,
        code: t.code
      }));

    return {
      stopId: Number(s.stop_id),
      sequence: Number(s.stop_sequence),
      stationId,
      stationName: s.station_name,
      latitude: Number(s.latitude),
      longitude: Number(s.longitude),
      plannedArrival: toIsoOrNull(s.planned_arrival),
      actualArrival: toIsoOrNull(s.actual_arrival),
      actualDeparture: toIsoOrNull(s.actual_departure),
      stopStatus: s.stop_status,
      role,
      deliveries
    };
  });

  const latestTemperature =
    tempRows.length > 0
      ? {
          logId: Number(tempRows[0].log_id),
          stationId: tempRows[0].station_id !== null ? Number(tempRows[0].station_id) : null,
          shipmentId: tempRows[0].shipment_id !== null ? Number(tempRows[0].shipment_id) : null,
          batchId: tempRows[0].batch_id !== null ? Number(tempRows[0].batch_id) : null,
          temperatureC: Number(tempRows[0].temperature_c),
          source: tempRows[0].source,
          recordedAt: toIsoOrNull(tempRows[0].recorded_at),
          withinRange:
            tempRows[0].batch_id !== null && tempRows[0].min_temp_c !== null
              ? Number(tempRows[0].temperature_c) >= Number(tempRows[0].min_temp_c) &&
                Number(tempRows[0].temperature_c) <= Number(tempRows[0].max_temp_c)
              : null
        }
      : null;

  return {
    ...summary,
    truck,
    stops,
    transfers,
    cargo,
    latestTemperature
  };
}

export default {
  listShipments,
  getShipmentDetail
};
