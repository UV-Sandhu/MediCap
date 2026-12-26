import env from '../config/env.js';
import { query } from '../db/pool.js';
import { badRequest, conflict, notFound } from '../utils/errors.js';
import { getSimulation } from '../sim/registry.js';
import { TruckAgent } from '../sim/TruckAgent.js';

const TRUCK_SELECT = `
  SELECT t.truck_id, t.plate_number, t.capacity_units, t.has_refrigeration,
         t.status, t.home_station_id, s.station_name AS home_station_name,
         t.current_latitude, t.current_longitude,
         (SELECT sh.shipment_id
          FROM shipments sh
          WHERE sh.truck_id = t.truck_id
            AND sh.status IN ('Planned', 'Loading', 'In Transit')
          ORDER BY sh.shipment_id DESC
          LIMIT 1) AS shipment_id
  FROM trucks t
  JOIN stations s ON s.station_id = t.home_station_id
`;

function mapTruck(row) {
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
    shipmentId: row.shipment_id !== null && row.shipment_id !== undefined ? Number(row.shipment_id) : null
  };
}

export async function listTrucks() {
  const rows = await query(`${TRUCK_SELECT} ORDER BY t.truck_id ASC`);
  return rows.map(mapTruck);
}

export async function getTruckById(truckId) {
  const rows = await query(`${TRUCK_SELECT} WHERE t.truck_id = ?`, [Number(truckId)]);
  if (rows.length === 0) {
    throw notFound(`Truck ${truckId} not found`);
  }
  return mapTruck(rows[0]);
}

export async function createTruck({ plateNumber, capacityUnits, hasRefrigeration, homeStationId }) {
  const stationRows = await query(
    'SELECT station_id, station_name, latitude, longitude, status FROM stations WHERE station_id = ?',
    [Number(homeStationId)]
  );
  if (stationRows.length === 0) {
    throw notFound(`Station ${homeStationId} not found`);
  }
  const station = stationRows[0];
  if (station.status !== 'Active') {
    throw badRequest('Home station must be Active');
  }

  const lat = Number(station.latitude);
  const lng = Number(station.longitude);

  const result = await query(
    `INSERT INTO trucks
       (plate_number, capacity_units, has_refrigeration, status, home_station_id, current_latitude, current_longitude)
     VALUES (?, ?, ?, 'Idle', ?, ?, ?)`,
    [plateNumber.trim(), Number(capacityUnits), Boolean(hasRefrigeration), Number(homeStationId), lat, lng]
  );

  const truck = await getTruckById(result.insertId);

  const manager = getSimulation();
  if (manager && typeof manager.addAgent === 'function') {
    const agent = new TruckAgent({
      truck: {
        truckId: truck.truckId,
        plateNumber: truck.plateNumber,
        hasRefrigeration: truck.hasRefrigeration,
        homeStation: {
          stationId: Number(station.station_id),
          stationName: station.station_name,
          latitude: lat,
          longitude: lng
        },
        position: { latitude: lat, longitude: lng },
        status: truck.status
      },
      world: manager.world,
      config: {
        speedKmh: env.TRUCK_SPEED_KMH ?? 60,
        dwellSimSeconds: (env.STOP_DWELL_MIN ?? 15) * 60,
        roadFactor: env.ROAD_FACTOR ?? 1.3
      }
    });
    manager.addAgent(agent);
  }

  return truck;
}

export async function updateTruck(truckId, { status, capacityUnits, hasRefrigeration } = {}) {
  const existing = await getTruckById(truckId);

  if (status !== undefined) {
    if (existing.status === 'In Transit' || existing.status === 'Loading') {
      throw conflict(
        'TRUCK_UNAVAILABLE',
        `Cannot change status of truck ${existing.plateNumber} while it is ${existing.status}`
      );
    }
  }

  const sets = [];
  const params = [];

  if (status !== undefined) {
    sets.push('status = ?');
    params.push(status);
  }
  if (capacityUnits !== undefined) {
    sets.push('capacity_units = ?');
    params.push(Number(capacityUnits));
  }
  if (hasRefrigeration !== undefined) {
    sets.push('has_refrigeration = ?');
    params.push(Boolean(hasRefrigeration));
  }

  if (sets.length > 0) {
    params.push(existing.truckId);
    await query(`UPDATE trucks SET ${sets.join(', ')} WHERE truck_id = ?`, params);
  }

  const updated = await getTruckById(existing.truckId);

  const manager = getSimulation();
  const agent = manager?.agents?.get(updated.truckId);
  if (agent) {
    if (status === 'Maintenance') {
      agent.setMaintenance?.(true);
    } else if (status === 'Idle') {
      agent.setMaintenance?.(false);
    }
    if (hasRefrigeration !== undefined) {
      agent.hasRefrigeration = Boolean(hasRefrigeration);
    }
  }

  return updated;
}

export default {
  listTrucks,
  getTruckById,
  createTruck,
  updateTruck
};
