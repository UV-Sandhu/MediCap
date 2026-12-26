import { query, withTransaction } from '../db/pool.js';
import { badRequest, forbidden, notFound, conflict } from '../utils/errors.js';
import { haversineKm } from '../utils/geo.js';
import { buildDistanceMatrix } from '../planner/graph.js';
import { bestOrder } from '../planner/orderStops.js';
import { selectTransfers } from '../planner/selectTransfers.js';
import { buildSchedule } from '../planner/schedule.js';
import { getSimulation } from '../sim/registry.js';
import { getShipmentDetail } from './shipmentService.js';
import env from '../config/env.js';

function toSqlDateTime(ms) {
  return new Date(ms).toISOString().slice(0, 19).replace('T', ' ');
}

function mapTruckRow(row) {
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
    shipmentId: row.shipment_id ? Number(row.shipment_id) : null
  };
}

const TRUCK_SELECT = `
  SELECT 
    t.truck_id,
    t.plate_number,
    t.capacity_units,
    t.has_refrigeration,
    t.status,
    t.home_station_id,
    s.station_name AS home_station_name,
    t.current_latitude,
    t.current_longitude,
    (SELECT sh.shipment_id FROM shipments sh WHERE sh.truck_id = t.truck_id AND sh.status IN ('Planned', 'Loading', 'In Transit') LIMIT 1) AS shipment_id
  FROM trucks t
  JOIN stations s ON t.home_station_id = s.station_id
`;

async function loadAndValidateChosenTransfers(user, transferIds) {
  if (!Array.isArray(transferIds) || transferIds.length === 0) {
    throw badRequest('transferIds is required and must contain 1 to 20 integers');
  }

  const uniqueTransferIds = [...new Set(transferIds.map(Number))];
  if (uniqueTransferIds.length > 20) {
    throw badRequest('transferIds cannot contain more than 20 transfers');
  }

  const chosenRows = await query(
    `SELECT 
       t.transfer_id,
       t.source_station_id,
       t.destination_station_id,
       t.shipment_id,
       t.status,
       COALESCE(SUM(ti.quantity), 0) AS units,
       MAX(CASE WHEN st.type_name != 'Ambient' THEN 1 ELSE 0 END) AS needs_cold
     FROM transfers t
     LEFT JOIN transfer_items ti ON t.transfer_id = ti.transfer_id
     LEFT JOIN medicine_batches mb ON ti.batch_id = mb.batch_id
     LEFT JOIN medicines m ON mb.medicine_id = m.medicine_id
     LEFT JOIN storage_types st ON m.storage_type_id = st.storage_type_id
     WHERE t.transfer_id IN (?)
     GROUP BY t.transfer_id, t.source_station_id, t.destination_station_id, t.shipment_id, t.status`,
    [uniqueTransferIds]
  );

  const foundIds = new Set(chosenRows.map((r) => Number(r.transfer_id)));
  const missing = uniqueTransferIds.filter((id) => !foundIds.has(id));
  if (missing.length > 0) {
    throw notFound(`Transfer ${missing[0]} not found`);
  }

  // Check each transfer must have status Dispatched and no shipment_id
  for (const t of chosenRows) {
    const code = `TR-${1000 + Number(t.transfer_id)}`;
    if (t.status !== 'Dispatched' || t.shipment_id !== null) {
      throw conflict(
        'INVALID_STATUS_TRANSITION',
        `Transfer ${code} cannot be planned: must have status 'Dispatched' and no shipment assigned (found status '${t.status}', shipment_id: ${t.shipment_id})`
      );
    }
  }

  // Operators may only plan transfers whose source is their own station
  if (user && user.role === 'Operator') {
    for (const t of chosenRows) {
      if (
        user.stationId !== null &&
        user.stationId !== undefined &&
        Number(t.source_station_id) !== Number(user.stationId)
      ) {
        throw forbidden(
          `Operators may only plan transfers originating from their own station (Station ${user.stationId})`
        );
      }
    }
  }

  // All chosen transfers must share one source
  const originStationId = Number(chosenRows[0].source_station_id);
  for (const t of chosenRows) {
    if (Number(t.source_station_id) !== originStationId) {
      throw badRequest('All chosen transfers must share the same source station');
    }
  }

  const chosenTransfers = chosenRows.map((r) => ({
    transferId: Number(r.transfer_id),
    sourceStationId: Number(r.source_station_id),
    destinationStationId: Number(r.destination_station_id),
    units: Number(r.units),
    needsCold: Boolean(Number(r.needs_cold) > 0)
  }));

  return { uniqueTransferIds, originStationId, chosenTransfers };
}

async function loadActiveStationsAndMatrix() {
  const stationRows = await query(
    "SELECT station_id, station_name, latitude, longitude, status FROM stations WHERE status = 'Active'"
  );
  const stationMap = new Map();
  const stations = stationRows.map((s) => {
    const st = {
      stationId: Number(s.station_id),
      stationName: s.station_name,
      latitude: Number(s.latitude),
      longitude: Number(s.longitude),
      status: s.status
    };
    stationMap.set(st.stationId, st);
    return st;
  });

  const dist = buildDistanceMatrix(stations, env.ROAD_FACTOR ?? 1.3);
  return { stationMap, dist };
}

async function findBestTruckAtOrigin(originStation, requiredUnits, needsCold) {
  const allTruckRows = await query(TRUCK_SELECT);
  const qualifyingTrucks = [];

  for (const tr of allTruckRows) {
    if (tr.status !== 'Idle') continue;
    const distToOrigin = haversineKm(
      { latitude: Number(tr.current_latitude), longitude: Number(tr.current_longitude) },
      { latitude: originStation.latitude, longitude: originStation.longitude }
    );
    if (distToOrigin > 1.0) continue;
    if (Number(tr.capacity_units) < requiredUnits) continue;
    if (needsCold && !Boolean(tr.has_refrigeration)) continue;

    qualifyingTrucks.push(tr);
  }

  if (qualifyingTrucks.length === 0) {
    return null;
  }

  qualifyingTrucks.sort((a, b) => {
    const capDiff = Number(a.capacity_units) - Number(b.capacity_units);
    if (capDiff !== 0) return capDiff;
    return Number(a.truck_id) - Number(b.truck_id);
  });

  return mapTruckRow(qualifyingTrucks[0]);
}

/**
 * Previews a shipment plan for given transfer IDs without modifying database state.
 *
 * @param {object} user Authenticated user
 * @param {object} input
 * @param {number[]} input.transferIds
 * @param {number} [input.truckId]
 * @param {number} [input.maxDetourPercent=25]
 * @returns {Promise<object>} PlanPreview
 */
export async function previewPlan(user, input = {}) {
  const { transferIds, truckId, maxDetourPercent = 25 } = input;

  const { uniqueTransferIds, originStationId, chosenTransfers } =
    await loadAndValidateChosenTransfers(user, transferIds);

  // Load candidates: other Dispatched transfers with no shipment from the same source
  const candidateRows = await query(
    `SELECT 
       t.transfer_id,
       t.source_station_id,
       t.destination_station_id,
       t.shipment_id,
       t.status,
       COALESCE(SUM(ti.quantity), 0) AS units,
       MAX(CASE WHEN st.type_name != 'Ambient' THEN 1 ELSE 0 END) AS needs_cold
     FROM transfers t
     LEFT JOIN transfer_items ti ON t.transfer_id = ti.transfer_id
     LEFT JOIN medicine_batches mb ON ti.batch_id = mb.batch_id
     LEFT JOIN medicines m ON mb.medicine_id = m.medicine_id
     LEFT JOIN storage_types st ON m.storage_type_id = st.storage_type_id
     WHERE t.source_station_id = ?
       AND t.status = 'Dispatched'
       AND t.shipment_id IS NULL
       AND t.transfer_id NOT IN (?)
     GROUP BY t.transfer_id, t.source_station_id, t.destination_station_id, t.shipment_id, t.status`,
    [originStationId, uniqueTransferIds]
  );

  const candidateTransfers = candidateRows.map((r) => ({
    transferId: Number(r.transfer_id),
    sourceStationId: Number(r.source_station_id),
    destinationStationId: Number(r.destination_station_id),
    units: Number(r.units),
    needsCold: Boolean(Number(r.needs_cold) > 0)
  }));

  const { stationMap, dist } = await loadActiveStationsAndMatrix();
  const originStation = stationMap.get(originStationId);
  if (!originStation) {
    throw notFound(`Origin station ${originStationId} not found or inactive`);
  }
  const originStationName = originStation.stationName;

  // Choose truck
  const chosenUnits = chosenTransfers.reduce((sum, t) => sum + t.units, 0);
  const chosenNeedsCold = chosenTransfers.some((t) => t.needsCold);
  let truck = null;
  const warnings = [];

  if (truckId !== undefined && truckId !== null) {
    const truckRows = await query(`${TRUCK_SELECT} WHERE t.truck_id = ?`, [Number(truckId)]);
    if (truckRows.length === 0) {
      throw notFound(`Truck ${truckId} not found`);
    }
    truck = mapTruckRow(truckRows[0]);
  } else {
    truck = await findBestTruckAtOrigin(originStation, chosenUnits, chosenNeedsCold);
    if (!truck) {
      warnings.push(`No idle truck is at ${originStationName}`);
    }
  }

  // Run R4 (selectTransfers)
  const truckCapacity = truck ? truck.capacityUnits : null;
  const truckHasRefrigeration = truck ? truck.hasRefrigeration : false;

  const selection = selectTransfers({
    chosen: chosenTransfers,
    candidates: candidateTransfers,
    originId: originStationId,
    dist,
    maxDetourPercent: Number(maxDetourPercent),
    truckCapacity,
    truckHasRefrigeration
  });

  // Warnings for manually chosen truck
  if (truckId !== undefined && truckId !== null && truck) {
    if (truck.status !== 'Idle') {
      warnings.push(`Chosen truck is ${truck.status}, not Idle`);
    }
    const distToOrigin = haversineKm(
      { latitude: truck.latitude, longitude: truck.longitude },
      { latitude: originStation.latitude, longitude: originStation.longitude }
    );
    if (distToOrigin > 1.0) {
      warnings.push(`Chosen truck is not at ${originStationName}`);
    }
    if (selection.requiresRefrigeration && !truck.hasRefrigeration) {
      warnings.push('Cargo needs refrigeration but the chosen truck has none');
    }
    if (selection.totalUnits > truck.capacityUnits) {
      warnings.push(
        `Cargo units (${selection.totalUnits}) exceed truck capacity (${truck.capacityUnits})`
      );
    }
  }

  // Run R5 (buildSchedule)
  const schedule = buildSchedule({
    originId: originStationId,
    order: selection.order,
    dist,
    speedKmh: env.TRUCK_SPEED_KMH ?? 60,
    dwellMin: env.STOP_DWELL_MIN ?? 15,
    startMs: Date.now(),
    simSpeed: env.SIM_SPEED ?? 60
  });

  // Assemble Contract PlanPreview stops
  const allIncludedTransfers = [...chosenTransfers, ...candidateTransfers].filter((t) =>
    selection.includedTransferIds.includes(t.transferId)
  );

  const stops = schedule.stops.map((s, idx) => {
    const station = stationMap.get(s.stationId);
    let role = 'INTERMEDIATE';
    if (idx === 0) {
      role = 'ORIGIN';
    } else if (idx === schedule.stops.length - 1) {
      role = 'FINAL';
    }

    const deliveries = allIncludedTransfers
      .filter((t) => t.destinationStationId === s.stationId)
      .map((t) => ({
        transferId: t.transferId,
        code: `TR-${1000 + t.transferId}`,
        units: t.units
      }));

    return {
      sequence: s.sequence,
      stationId: s.stationId,
      stationName: station?.stationName ?? `Station ${s.stationId}`,
      latitude: station ? station.latitude : 0,
      longitude: station ? station.longitude : 0,
      role,
      distanceFromPreviousKm: s.distanceFromPreviousKm,
      etaMinutesFromStart: s.etaMinutesFromStart,
      deliveries
    };
  });

  return {
    sourceStationId: originStationId,
    truck,
    stops,
    includedTransferIds: selection.includedTransferIds,
    suggestedTransferIds: selection.suggestedTransferIds,
    excluded: selection.excluded,
    totalDistanceKm: schedule.totalKm,
    estimatedMinutes: schedule.estimatedMinutes,
    totalUnits: selection.totalUnits,
    requiresRefrigeration: selection.requiresRefrigeration,
    warnings
  };
}

/**
 * Launches a shipment for exactly the given transfer IDs (never auto-adding extra transfers).
 * Creates the shipment, shipment_stops, assigns transfers, sets truck to Loading in one transaction,
 * then notifies the simulation manager (if registered).
 *
 * @param {object} user Authenticated user
 * @param {object} input
 * @param {number[]} input.transferIds
 * @param {number} [input.truckId]
 * @returns {Promise<object>} ShipmentDetail
 */
export async function launchShipment(user, input = {}) {
  const { transferIds, truckId } = input;

  const { uniqueTransferIds, originStationId, chosenTransfers } =
    await loadAndValidateChosenTransfers(user, transferIds);

  const { stationMap, dist } = await loadActiveStationsAndMatrix();
  const originStation = stationMap.get(originStationId);
  if (!originStation) {
    throw notFound(`Origin station ${originStationId} not found or inactive`);
  }

  const chosenUnits = chosenTransfers.reduce((sum, t) => sum + t.units, 0);
  const chosenNeedsCold = chosenTransfers.some((t) => t.needsCold);

  let truck = null;
  if (truckId !== undefined && truckId !== null) {
    const truckRows = await query(`${TRUCK_SELECT} WHERE t.truck_id = ?`, [Number(truckId)]);
    if (truckRows.length === 0) {
      throw notFound(`Truck ${truckId} not found`);
    }
    truck = mapTruckRow(truckRows[0]);

    const distToOrigin = haversineKm(
      { latitude: truck.latitude, longitude: truck.longitude },
      { latitude: originStation.latitude, longitude: originStation.longitude }
    );
    if (truck.status !== 'Idle' || distToOrigin > 1.0) {
      throw conflict(
        'TRUCK_UNAVAILABLE',
        `Truck ${truck.plateNumber} is not Idle at ${originStation.stationName}`
      );
    }
    if (chosenNeedsCold && !truck.hasRefrigeration) {
      throw conflict(
        'REFRIGERATION_REQUIRED',
        `Cargo requires refrigeration but truck ${truck.plateNumber} is not refrigerated`
      );
    }
    if (chosenUnits > truck.capacityUnits) {
      throw conflict(
        'CAPACITY_EXCEEDED',
        `Cargo units (${chosenUnits}) exceed truck ${truck.plateNumber} capacity (${truck.capacityUnits})`
      );
    }
  } else {
    truck = await findBestTruckAtOrigin(originStation, chosenUnits, chosenNeedsCold);
    if (!truck) {
      throw conflict(
        'TRUCK_UNAVAILABLE',
        `No qualifying idle truck is available at ${originStation.stationName}`
      );
    }
  }

  // Recompute optimal order and schedule strictly for the chosen transfers (no smart-stop additions)
  const destinationIds = [...new Set(chosenTransfers.map((t) => t.destinationStationId))];
  const route = bestOrder(originStationId, destinationIds, dist);

  const startMs = Date.now();
  const dwellMin = env.STOP_DWELL_MIN ?? 15;
  const simSpeed = env.SIM_SPEED ?? 60;
  const schedule = buildSchedule({
    originId: originStationId,
    order: route.order,
    dist,
    speedKmh: env.TRUCK_SPEED_KMH ?? 60,
    dwellMin,
    startMs,
    simSpeed
  });

  const nowSql = toSqlDateTime(startMs);
  const plannedDepartureMs = startMs + Math.round(((dwellMin * 60) / simSpeed) * 1000);
  const plannedDepartureSql = toSqlDateTime(plannedDepartureMs);

  const shipmentId = await withTransaction(async (conn) => {
    const [lockedTrucks] = await conn.query(
      'SELECT truck_id, status, plate_number FROM trucks WHERE truck_id = ? FOR UPDATE',
      [truck.truckId]
    );
    if (lockedTrucks.length === 0 || lockedTrucks[0].status !== 'Idle') {
      throw conflict(
        'TRUCK_UNAVAILABLE',
        `Truck ${truck.plateNumber} is no longer Idle`
      );
    }

    const [lockedTransfers] = await conn.query(
      'SELECT transfer_id, status, shipment_id FROM transfers WHERE transfer_id IN (?) FOR UPDATE',
      [uniqueTransferIds]
    );
    if (lockedTransfers.length !== uniqueTransferIds.length) {
      throw notFound('One or more transfers were not found');
    }
    for (const tr of lockedTransfers) {
      const code = `TR-${1000 + Number(tr.transfer_id)}`;
      if (tr.status !== 'Dispatched' || tr.shipment_id !== null) {
        throw conflict(
          'INVALID_STATUS_TRANSITION',
          `Transfer ${code} is no longer available for dispatch (status: '${tr.status}', shipment_id: ${tr.shipment_id})`
        );
      }
    }

    const [shipRes] = await conn.query(
      `INSERT INTO shipments (truck_id, status, planned_departure, created_by)
       VALUES (?, 'Loading', ?, ?)`,
      [truck.truckId, plannedDepartureSql, user.userId]
    );
    const newShipmentId = shipRes.insertId;

    for (let i = 0; i < schedule.stops.length; i++) {
      const stop = schedule.stops[i];
      const isOrigin = i === 0;
      const stopStatus = isOrigin ? 'Arrived' : 'Pending';
      const actualArrival = isOrigin ? nowSql : null;
      const plannedArrival = toSqlDateTime(stop.plannedArrivalMs);

      await conn.query(
        `INSERT INTO shipment_stops
           (shipment_id, stop_sequence, station_id, planned_arrival, actual_arrival, stop_status)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [newShipmentId, stop.sequence, stop.stationId, plannedArrival, actualArrival, stopStatus]
      );
    }

    await conn.query(
      'UPDATE transfers SET shipment_id = ? WHERE transfer_id IN (?)',
      [newShipmentId, uniqueTransferIds]
    );

    await conn.query(
      "UPDATE trucks SET status = 'Loading' WHERE truck_id = ?",
      [truck.truckId]
    );

    return newShipmentId;
  });

  // Notify simulation manager after commit (no-op if not registered yet)
  try {
    await getSimulation()?.assignShipment?.(shipmentId);
  } catch (err) {
    console.error(`[planner] assignShipment(${shipmentId}) failed:`, err.message);
  }

  return getShipmentDetail(user, shipmentId);
}

export default {
  previewPlan,
  launchShipment
};
