import { query, withTransaction } from '../db/pool.js';

function toSqlDateTime(value = new Date()) {
  const date = value instanceof Date ? value : new Date(value);
  return date.toISOString().slice(0, 19).replace('T', ' ');
}

function mapStopRow(row) {
  return {
    stopId: Number(row.stop_id),
    sequence: Number(row.stop_sequence),
    stationId: Number(row.station_id),
    latitude: Number(row.latitude),
    longitude: Number(row.longitude),
    status: row.stop_status
  };
}

/**
 * Loads all active stations.
 */
export async function loadStations() {
  const rows = await query(
    `SELECT station_id, station_name, latitude, longitude, status
     FROM stations
     WHERE status = 'Active'
     ORDER BY station_id ASC`
  );

  return rows.map((r) => ({
    stationId: Number(r.station_id),
    stationName: r.station_name,
    latitude: Number(r.latitude),
    longitude: Number(r.longitude),
    status: r.status
  }));
}

/**
 * Loads all trucks with their home station info and current position.
 */
export async function loadTrucks() {
  const rows = await query(
    `SELECT t.truck_id, t.plate_number, t.capacity_units, t.has_refrigeration,
            t.status, t.home_station_id,
            s.station_name AS home_station_name,
            s.latitude AS home_latitude, s.longitude AS home_longitude,
            t.current_latitude, t.current_longitude
     FROM trucks t
     JOIN stations s ON s.station_id = t.home_station_id
     ORDER BY t.truck_id ASC`
  );

  return rows.map((r) => ({
    truckId: Number(r.truck_id),
    plateNumber: r.plate_number,
    capacityUnits: Number(r.capacity_units),
    hasRefrigeration: Boolean(r.has_refrigeration),
    status: r.status,
    homeStationId: Number(r.home_station_id),
    homeStationName: r.home_station_name,
    homeStation: {
      stationId: Number(r.home_station_id),
      stationName: r.home_station_name,
      latitude: Number(r.home_latitude),
      longitude: Number(r.home_longitude)
    },
    position: {
      latitude: Number(r.current_latitude),
      longitude: Number(r.current_longitude)
    }
  }));
}

/**
 * Loads all active shipments (status Loading or In Transit) with ordered stops.
 */
export async function loadActiveShipments() {
  const shipRows = await query(
    `SELECT shipment_id, truck_id, status, created_by
     FROM shipments
     WHERE status IN ('Loading', 'In Transit')
     ORDER BY shipment_id ASC`
  );

  if (shipRows.length === 0) {
    return [];
  }

  const ids = shipRows.map((s) => Number(s.shipment_id));
  const stopRows = await query(
    `SELECT ss.stop_id, ss.shipment_id, ss.stop_sequence, ss.station_id,
            ss.stop_status, s.latitude, s.longitude
     FROM shipment_stops ss
     JOIN stations s ON s.station_id = ss.station_id
     WHERE ss.shipment_id IN (?)
     ORDER BY ss.shipment_id ASC, ss.stop_sequence ASC`,
    [ids]
  );

  const stopsByShipment = new Map();
  for (const row of stopRows) {
    const shId = Number(row.shipment_id);
    if (!stopsByShipment.has(shId)) stopsByShipment.set(shId, []);
    stopsByShipment.get(shId).push(mapStopRow(row));
  }

  return shipRows.map((s) => {
    const shipmentId = Number(s.shipment_id);
    return {
      shipmentId,
      truckId: Number(s.truck_id),
      status: s.status,
      createdBy: Number(s.created_by),
      stops: stopsByShipment.get(shipmentId) ?? []
    };
  });
}

/**
 * Loads one shipment's execution plan with ordered stops.
 */
export async function loadPlan(shipmentId) {
  const shipRows = await query(
    `SELECT shipment_id, truck_id, status, created_by
     FROM shipments
     WHERE shipment_id = ?`,
    [Number(shipmentId)]
  );

  if (shipRows.length === 0) {
    return null;
  }

  const stopRows = await query(
    `SELECT ss.stop_id, ss.shipment_id, ss.stop_sequence, ss.station_id,
            ss.stop_status, s.latitude, s.longitude
     FROM shipment_stops ss
     JOIN stations s ON s.station_id = ss.station_id
     WHERE ss.shipment_id = ?
     ORDER BY ss.stop_sequence ASC`,
    [Number(shipmentId)]
  );

  const s = shipRows[0];
  return {
    shipmentId: Number(s.shipment_id),
    truckId: Number(s.truck_id),
    status: s.status,
    createdBy: Number(s.created_by),
    stops: stopRows.map(mapStopRow)
  };
}

/**
 * Marks a shipment as departed (idempotent transaction guarded by expected statuses).
 */
export async function markDeparted(shipmentId, originStopId, now = new Date()) {
  const nowSql = toSqlDateTime(now);

  await withTransaction(async (conn) => {
    const [shipRows] = await conn.query(
      'SELECT shipment_id, truck_id, status, created_by FROM shipments WHERE shipment_id = ? FOR UPDATE',
      [Number(shipmentId)]
    );
    if (shipRows.length === 0) return;

    const shipment = shipRows[0];
    const createdBy = Number(shipment.created_by);

    await conn.query(
      `UPDATE shipments
       SET status = 'In Transit', started_at = COALESCE(started_at, ?)
       WHERE shipment_id = ? AND status = 'Loading'`,
      [nowSql, Number(shipmentId)]
    );

    if (originStopId !== null && originStopId !== undefined) {
      await conn.query(
        `UPDATE shipment_stops
         SET stop_status = 'Completed', actual_departure = COALESCE(actual_departure, ?)
         WHERE stop_id = ? AND stop_status IN ('Pending', 'Arrived')`,
        [nowSql, Number(originStopId)]
      );
    }

    await conn.query(
      `UPDATE trucks
       SET status = 'In Transit'
       WHERE truck_id = ? AND status = 'Loading'`,
      [Number(shipment.truck_id)]
    );

    const [transferRows] = await conn.query(
      `SELECT transfer_id
       FROM transfers
       WHERE shipment_id = ? AND status = 'Dispatched'
       FOR UPDATE`,
      [Number(shipmentId)]
    );

    for (const tr of transferRows) {
      const transferId = Number(tr.transfer_id);
      const [upd] = await conn.query(
        `UPDATE transfers
         SET status = 'In Transit'
         WHERE transfer_id = ? AND status = 'Dispatched'`,
        [transferId]
      );
      if (upd.affectedRows > 0) {
        await conn.query(
          `INSERT INTO transfer_status_history (transfer_id, status, changed_by, changed_at)
           VALUES (?, 'In Transit', ?, ?)`,
          [transferId, createdBy, nowSql]
        );
      }
    }
  });
}

/**
 * Marks a stop as Arrived (idempotent guard on stop_status = 'Pending').
 */
export async function markArrived(stopId, now = new Date()) {
  const nowSql = toSqlDateTime(now);
  await query(
    `UPDATE shipment_stops
     SET stop_status = 'Arrived', actual_arrival = COALESCE(actual_arrival, ?)
     WHERE stop_id = ? AND stop_status = 'Pending'`,
    [nowSql, Number(stopId)]
  );
}

/**
 * Marks a stop as Completed / unloaded (idempotent guard on stop_status IN ('Arrived', 'Pending')).
 */
export async function markUnloaded(stopId, now = new Date()) {
  const nowSql = toSqlDateTime(now);
  await query(
    `UPDATE shipment_stops
     SET stop_status = 'Completed', actual_departure = COALESCE(actual_departure, ?)
     WHERE stop_id = ? AND stop_status IN ('Arrived', 'Pending')`,
    [nowSql, Number(stopId)]
  );
}

/**
 * Marks a shipment as Completed (idempotent guard on status IN ('Loading', 'In Transit')).
 */
export async function markShipmentCompleted(shipmentId, now = new Date()) {
  const nowSql = toSqlDateTime(now);
  await query(
    `UPDATE shipments
     SET status = 'Completed', completed_at = COALESCE(completed_at, ?)
     WHERE shipment_id = ? AND status IN ('Loading', 'In Transit')`,
    [nowSql, Number(shipmentId)]
  );
}

/**
 * Updates a truck's status and/or position.
 */
export async function setTruck(truckId, { status, latitude, longitude } = {}) {
  const sets = [];
  const params = [];

  if (status !== undefined) {
    sets.push('status = ?');
    params.push(status);
  }
  if (latitude !== undefined) {
    sets.push('current_latitude = ?');
    params.push(latitude);
  }
  if (longitude !== undefined) {
    sets.push('current_longitude = ?');
    params.push(longitude);
  }

  if (sets.length === 0) return;
  params.push(Number(truckId));

  await query(`UPDATE trucks SET ${sets.join(', ')} WHERE truck_id = ?`, params);
}

/**
 * Persists positions for multiple trucks in a single UPDATE query.
 * @param {Array<{ truckId: number, latitude: number, longitude: number }>} list
 */
export async function savePositions(list) {
  if (!Array.isArray(list) || list.length === 0) return;

  const ids = [];
  const latCases = [];
  const lngCases = [];
  const latParams = [];
  const lngParams = [];

  for (const item of list) {
    const id = Number(item.truckId);
    ids.push(id);
    latCases.push('WHEN ? THEN ?');
    latParams.push(id, Number(item.latitude));
    lngCases.push('WHEN ? THEN ?');
    lngParams.push(id, Number(item.longitude));
  }

  const sql = `
    UPDATE trucks
    SET current_latitude = CASE truck_id ${latCases.join(' ')} ELSE current_latitude END,
        current_longitude = CASE truck_id ${lngCases.join(' ')} ELSE current_longitude END
    WHERE truck_id IN (?)
  `;

  await query(sql, [...latParams, ...lngParams, ids]);
}

/**
 * Returns the first Operator of the given station, else the first Admin,
 * shaped as `{ userId, role: 'Admin', stationId: null }`.
 */
export async function getSystemActor(stationId) {
  if (stationId !== null && stationId !== undefined) {
    const opRows = await query(
      `SELECT user_id FROM users
       WHERE role = 'Operator' AND station_id = ?
       ORDER BY user_id ASC
       LIMIT 1`,
      [Number(stationId)]
    );
    if (opRows.length > 0) {
      return { userId: Number(opRows[0].user_id), role: 'Admin', stationId: null };
    }
  }

  const adminRows = await query(
    `SELECT user_id FROM users
     WHERE role = 'Admin'
     ORDER BY user_id ASC
     LIMIT 1`
  );
  if (adminRows.length > 0) {
    return { userId: Number(adminRows[0].user_id), role: 'Admin', stationId: null };
  }

  return { userId: 1, role: 'Admin', stationId: null };
}

/**
 * Returns IDs of In Transit transfers belonging to a shipment destined for a station.
 */
export async function getInTransitTransfersForStop(shipmentId, stationId) {
  const rows = await query(
    `SELECT transfer_id
     FROM transfers
     WHERE shipment_id = ? AND destination_station_id = ? AND status = 'In Transit'
     ORDER BY transfer_id ASC`,
    [Number(shipmentId), Number(stationId)]
  );
  return rows.map((r) => Number(r.transfer_id));
}

export default {
  loadStations,
  loadTrucks,
  loadActiveShipments,
  loadPlan,
  markDeparted,
  markArrived,
  markUnloaded,
  markShipmentCompleted,
  setTruck,
  savePositions,
  getSystemActor,
  getInTransitTransfersForStop
};
