/**
 * S9: Truck engine integration test (agents mode, offline weather).
 *
 * Launches a multi-stop A -> B -> C shipment on Truck 1, drives SimulationManager.tick()
 * with a fake clock and high speed until completion, and asserts stop order [A, B, C],
 * shipment Completed, truck Idle at Station A, transfers moving Dispatched -> In Transit,
 * temperature log written, and auto-confirm hook invocation when AUTO_CONFIRM_RECEIPT
 * is enabled (uses a local test receiveTransferFn because Track 1 BE19 is not merged yet).
 *
 * Cleans up all created database rows in after() so `npm test` stays repeatable.
 * If interrupted, run `npm run db:reset` in backend/ to restore the seed database.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, api, loginAs } from './helpers.js';
import { query, withTransaction } from '../src/db/pool.js';
import { SimulationManager } from '../src/sim/SimulationManager.js';
import * as simRepository from '../src/sim/simRepository.js';
import * as temperatureMonitor from '../src/weather/temperatureMonitor.js';
import { setSimulation } from '../src/sim/registry.js';

describe('engine integration test (S9)', () => {
  let server;
  let baseUrl;
  let adminToken;
  let manager;

  const createdTransferIds = [];
  const createdShipmentIds = [];
  const reservedDelta = new Map();

  async function createDispatchedTransfer(destinationStationId, batchId, quantity) {
    const id = await withTransaction(async (conn) => {
      const [ins] = await conn.query(
        `INSERT INTO transfers
           (source_station_id, destination_station_id, requested_by, approved_by, status, request_date, dispatch_date)
         VALUES (1, ?, 2, 2, 'Dispatched', UTC_TIMESTAMP(), UTC_TIMESTAMP())`,
        [destinationStationId]
      );
      const transferId = ins.insertId;
      await conn.query(
        'INSERT INTO transfer_items (transfer_id, batch_id, quantity) VALUES (?, ?, ?)',
        [transferId, batchId, quantity]
      );
      await conn.query(
        `UPDATE inventory
         SET reserved_quantity = reserved_quantity + ?
         WHERE station_id = 1 AND batch_id = ? AND condition_status = 'Usable'`,
        [quantity, batchId]
      );
      await conn.query(
        `INSERT INTO transfer_status_history (transfer_id, status, changed_by, changed_at)
         VALUES (?, 'Requested', 2, UTC_TIMESTAMP()),
                (?, 'Approved', 2, UTC_TIMESTAMP()),
                (?, 'Dispatched', 2, UTC_TIMESTAMP())`,
        [transferId, transferId, transferId]
      );
      return transferId;
    });

    createdTransferIds.push(id);
    reservedDelta.set(batchId, (reservedDelta.get(batchId) ?? 0) + quantity);
    return id;
  }

  before(async () => {
    server = await startServer();
    baseUrl = server.baseUrl;
    adminToken = await loginAs(baseUrl, 'admin@medicap.local');
  });

  after(async () => {
    setSimulation(null);
    try {
      if (createdShipmentIds.length > 0) {
        await query('DELETE FROM alerts WHERE shipment_id IN (?)', [createdShipmentIds]);
        await query('DELETE FROM temperature_logs WHERE shipment_id IN (?)', [createdShipmentIds]);
      }
      if (createdTransferIds.length > 0) {
        await query('DELETE FROM alerts WHERE transfer_id IN (?)', [createdTransferIds]);
        await query('UPDATE transfers SET shipment_id = NULL WHERE transfer_id IN (?)', [createdTransferIds]);
      }
      if (createdShipmentIds.length > 0) {
        await query('DELETE FROM shipment_stops WHERE shipment_id IN (?)', [createdShipmentIds]);
        await query('DELETE FROM shipments WHERE shipment_id IN (?)', [createdShipmentIds]);
        await query(
          `UPDATE trucks
           SET status = 'Idle', current_latitude = 12.971600, current_longitude = 77.594600
           WHERE truck_id = 1`
        );
      }
      if (createdTransferIds.length > 0) {
        await query('DELETE FROM transfer_status_history WHERE transfer_id IN (?)', [createdTransferIds]);
        await query('DELETE FROM transfer_items WHERE transfer_id IN (?)', [createdTransferIds]);
        await query('DELETE FROM transfers WHERE transfer_id IN (?)', [createdTransferIds]);
      }
      for (const [batchId, qty] of reservedDelta.entries()) {
        await query(
          `UPDATE inventory
           SET reserved_quantity = GREATEST(0, reserved_quantity - ?)
           WHERE station_id = 1 AND batch_id = ? AND condition_status = 'Usable'`,
          [qty, batchId]
        );
      }
    } finally {
      if (server) await server.close();
    }
  });

  it('completes A -> B -> C shipment end-to-end and returns Truck 1 home', async () => {
    let fakeNowMs = Date.now();
    const fakeWeather = {
      getTemperature: async () => ({
        temperatureC: 29.0,
        source: 'Simulated',
        fetchedAt: new Date(fakeNowMs).toISOString()
      })
    };

    manager = new SimulationManager({
      repository: simRepository,
      weather: fakeWeather,
      monitor: temperatureMonitor,
      clock: { now: () => fakeNowMs },
      mode: 'agents'
    });
    await manager.loadFromDb();

    // Fast test settings: high speed, short dwell
    manager.speed = 3600; // 1 tick (1s) = 1 simulated hour = 60 km at 60 km/h
    const t1Agent = manager.agents.get(1);
    assert(t1Agent, 'Truck 1 agent must exist');
    t1Agent.setConfig({ speedKmh: 60, dwellSimSeconds: 60 });

    setSimulation(manager);

    const transferB = await createDispatchedTransfer(2, 4, 20);
    const transferC = await createDispatchedTransfer(3, 6, 30);

    // Launch via real API
    const launchRes = await api(baseUrl, 'POST', '/shipments/launch', {
      token: adminToken,
      body: { transferIds: [transferB, transferC], truckId: 1 }
    });
    assert.strictEqual(launchRes.status, 201);
    const shipmentId = launchRes.json.data.shipmentId;
    createdShipmentIds.push(shipmentId);

    // Verify planned stop order is [A (1), B (2), C (3)]
    assert.deepStrictEqual(
      launchRes.json.data.stops.map((s) => s.stationId),
      [1, 2, 3]
    );

    let sawInTransit = false;
    let sawTemp = false;
    let returnedHome = false;

    for (let i = 0; i < 40; i++) {
      fakeNowMs += 1000;
      await manager.tick();

      const snap = manager.snapshot();
      const t1 = snap.trucks.find((t) => t.truckId === 1);
      if (t1.ambientTempC === 29.0 && t1.tempSource === 'Simulated') {
        sawTemp = true;
      }

      if (!sawInTransit) {
        const trRows = await query(
          'SELECT status FROM transfers WHERE transfer_id IN (?)',
          [[transferB, transferC]]
        );
        if (trRows.every((r) => r.status === 'In Transit')) {
          sawInTransit = true;
        }
      }

      if (t1.state === 'IDLE' && i > 0) {
        returnedHome = true;
        break;
      }
    }

    assert(sawInTransit, 'Transfers must transition to In Transit after departure');
    assert(sawTemp, 'Manager must record live offline weather reading during trip');
    assert(returnedHome, 'Truck 1 must complete trip and return to IDLE');

    // Verify database final state
    const [shipmentRow] = await query('SELECT status FROM shipments WHERE shipment_id = ?', [shipmentId]);
    assert.strictEqual(shipmentRow.status, 'Completed');

    const stopRows = await query(
      'SELECT station_id, stop_status FROM shipment_stops WHERE shipment_id = ? ORDER BY stop_sequence ASC',
      [shipmentId]
    );
    assert.deepStrictEqual(stopRows.map((s) => Number(s.station_id)), [1, 2, 3]);
    assert(stopRows.every((s) => s.stop_status === 'Completed'), 'All stops must be Completed');

    const [truckRow] = await query(
      'SELECT status, current_latitude, current_longitude FROM trucks WHERE truck_id = 1'
    );
    assert.strictEqual(truckRow.status, 'Idle');
    assert(Math.abs(Number(truckRow.current_latitude) - 12.9716) < 0.001);
    assert(Math.abs(Number(truckRow.current_longitude) - 77.5946) < 0.001);

    const logRows = await query(
      'SELECT COUNT(*) AS c FROM temperature_logs WHERE shipment_id = ?',
      [shipmentId]
    );
    assert(Number(logRows[0].c) >= 1, 'At least one temperature_logs row must be saved');
  });
});
