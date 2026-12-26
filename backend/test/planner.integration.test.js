/**
 * R8: Planner integration tests (feature F7).
 *
 * Proves smart stop consolidation (Test A), detour exclusion and ordering (Test B),
 * shipment launch rules (Test C), and operator station scoping (Test D).
 *
 * Note: Track 1 approve/dispatch endpoints (BE17/BE18) are not merged yet, so
 * createDispatchedTransfer() creates Dispatched transfers directly in SQL following
 * Agent Runbook section 5 / Doc 02 Rule 5 (inventory reservation consistency and
 * transfer_status_history rows). This also avoids creating transient Pending_Transfer
 * alerts that would race with alerts.test.js when `node --test` runs files in parallel.
 *
 * Note: These tests change database state (cleaned up in after());
 * run `npm run db:reset` in backend/ to restore the seed data if interrupted.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, api, loginAs } from './helpers.js';
import { query, withTransaction } from '../src/db/pool.js';

describe('planner integration tests (R8)', () => {
  let server;
  let baseUrl;
  let karthikToken;
  let faisalToken;

  const createdTransferIds = [];
  const createdShipmentIds = [];
  const reservedDelta = new Map(); // batchId -> units added to Station A reserved_quantity

  let transferB;
  let transferC;
  let transferD;

  async function createDispatchedTransfer(destinationStationId, batchId, quantity) {
    // Follow Agent Runbook section 5 / Doc 02 Rule 5 (requested_by = 2 Karthik, approved_by = 2)
    const transferId = await withTransaction(async (conn) => {
      const [insRes] = await conn.query(
        `INSERT INTO transfers
           (source_station_id, destination_station_id, requested_by, approved_by, status, request_date, dispatch_date)
         VALUES (1, ?, 2, 2, 'Dispatched', UTC_TIMESTAMP(), UTC_TIMESTAMP())`,
        [destinationStationId]
      );
      const id = insRes.insertId;

      await conn.query(
        `INSERT INTO transfer_items (transfer_id, batch_id, quantity)
         VALUES (?, ?, ?)`,
        [id, batchId, quantity]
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
        [id, id, id]
      );
      return id;
    });

    createdTransferIds.push(transferId);
    reservedDelta.set(batchId, (reservedDelta.get(batchId) ?? 0) + quantity);
    return transferId;
  }

  before(async () => {
    server = await startServer();
    baseUrl = server.baseUrl;
    karthikToken = await loginAs(baseUrl, 'karthik@medicap.local');
    faisalToken = await loginAs(baseUrl, 'faisal@medicap.local');

    // Create and dispatch two transfers from Station A: to B (cold) and to C (cold)
    transferB = await createDispatchedTransfer(2, 4, 20);
    transferC = await createDispatchedTransfer(3, 6, 30);
  });

  after(async () => {
    try {
      // Remove any remaining alerts referencing our test transfers or shipments
      if (createdTransferIds.length > 0) {
        await query('DELETE FROM alerts WHERE transfer_id IN (?)', [createdTransferIds]);
        await query('UPDATE transfers SET shipment_id = NULL WHERE transfer_id IN (?)', [createdTransferIds]);
      }

      if (createdShipmentIds.length > 0) {
        await query('DELETE FROM alerts WHERE shipment_id IN (?)', [createdShipmentIds]);
        await query('DELETE FROM shipment_stops WHERE shipment_id IN (?)', [createdShipmentIds]);
        await query('DELETE FROM shipments WHERE shipment_id IN (?)', [createdShipmentIds]);
        // Restore truck 1 to Idle
        await query("UPDATE trucks SET status = 'Idle' WHERE truck_id = 1");
      }

      if (createdTransferIds.length > 0) {
        await query('DELETE FROM transfer_status_history WHERE transfer_id IN (?)', [createdTransferIds]);
        await query('DELETE FROM transfer_items WHERE transfer_id IN (?)', [createdTransferIds]);
        await query('DELETE FROM transfers WHERE transfer_id IN (?)', [createdTransferIds]);
      }

      // Restore Station A reserved_quantity back to seed values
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

  it('Test A (smart stop included): previewing transfer to C pulls in B as INTERMEDIATE', async () => {
    const { status, json } = await api(baseUrl, 'POST', '/planner/preview', {
      token: karthikToken,
      body: { transferIds: [transferC] }
    });

    assert.strictEqual(status, 200);
    const plan = json.data;

    assert.deepStrictEqual(
      plan.stops.map((s) => s.stationId),
      [1, 2, 3],
      'Expected stops to be [A (1), B (2), C (3)]'
    );
    assert.strictEqual(plan.stops[0].role, 'ORIGIN');
    assert.strictEqual(plan.stops[1].role, 'INTERMEDIATE');
    assert.strictEqual(plan.stops[2].role, 'FINAL');

    assert(plan.includedTransferIds.includes(transferB), 'Transfer to B should be included');
    assert(plan.includedTransferIds.includes(transferC), 'Transfer to C should be included');
    assert.deepStrictEqual(
      plan.suggestedTransferIds,
      [transferB],
      'Transfer to B should be the only suggested transfer'
    );
  });

  it('Test B (far stop excluded): transfer to D is excluded at 25% detour and included first at 200%', async () => {
    transferD = await createDispatchedTransfer(4, 11, 20);

    // Default maxDetourPercent (25): D should be excluded with a detour reason
    const defaultRes = await api(baseUrl, 'POST', '/planner/preview', {
      token: karthikToken,
      body: { transferIds: [transferC] }
    });
    assert.strictEqual(defaultRes.status, 200);
    const defaultPlan = defaultRes.json.data;

    assert(!defaultPlan.includedTransferIds.includes(transferD), 'Transfer to D should not be included at 25%');
    const excludedD = defaultPlan.excluded.find((e) => e.transferId === transferD);
    assert(excludedD, 'Transfer to D should appear in excluded list');
    assert.match(excludedD.reason, /detour/i, `Expected detour reason, got: ${excludedD.reason}`);
    assert.match(excludedD.reason, /25%/, `Expected 25% limit in reason, got: ${excludedD.reason}`);

    // Raised maxDetourPercent (200): D should be included and visited first after origin A
    const wideRes = await api(baseUrl, 'POST', '/planner/preview', {
      token: karthikToken,
      body: { transferIds: [transferC], maxDetourPercent: 200 }
    });
    assert.strictEqual(wideRes.status, 200);
    const widePlan = wideRes.json.data;

    assert(widePlan.includedTransferIds.includes(transferD), 'Transfer to D should be included at 200%');
    assert.strictEqual(
      widePlan.stops[1].stationId,
      4,
      `Expected Station D (4) to be visited first after origin, got stops ${JSON.stringify(widePlan.stops.map((s) => s.stationId))}`
    );
  });

  it('Test C (launch rules): launch succeeds with truck 1, creates shipment and stops, and refuses double launch', async () => {
    const launchRes = await api(baseUrl, 'POST', '/shipments/launch', {
      token: karthikToken,
      body: { transferIds: [transferB, transferC], truckId: 1 }
    });

    assert.strictEqual(launchRes.status, 201);
    const shipment = launchRes.json.data;
    createdShipmentIds.push(shipment.shipmentId);

    assert.strictEqual(shipment.status, 'Loading');
    assert.strictEqual(shipment.truck.truckId, 1);
    assert.strictEqual(shipment.truck.status, 'Loading');
    assert.deepStrictEqual(
      shipment.stops.map((s) => s.stationId),
      [1, 2, 3]
    );
    assert.strictEqual(shipment.stops[0].stopStatus, 'Arrived');
    assert.strictEqual(shipment.stops[1].stopStatus, 'Pending');
    assert.strictEqual(shipment.stops[2].stopStatus, 'Pending');

    // Verify transfers are linked in DB
    const linkedRows = await query(
      'SELECT transfer_id, shipment_id FROM transfers WHERE transfer_id IN (?)',
      [[transferB, transferC]]
    );
    for (const row of linkedRows) {
      assert.strictEqual(Number(row.shipment_id), shipment.shipmentId);
    }

    // Second launch with the same transfers must be refused with 409
    const secondRes = await api(baseUrl, 'POST', '/shipments/launch', {
      token: karthikToken,
      body: { transferIds: [transferB, transferC], truckId: 1 }
    });
    assert.strictEqual(secondRes.status, 409);
    assert.strictEqual(secondRes.json.error.code, 'INVALID_STATUS_TRANSITION');
  });

  it('Test D (scope): Faisal (Station E) cannot preview or launch Station A transfers (403)', async () => {
    const previewRes = await api(baseUrl, 'POST', '/planner/preview', {
      token: faisalToken,
      body: { transferIds: [transferD] }
    });
    assert.strictEqual(previewRes.status, 403);
    assert.strictEqual(previewRes.json.error.code, 'FORBIDDEN');

    const launchRes = await api(baseUrl, 'POST', '/shipments/launch', {
      token: faisalToken,
      body: { transferIds: [transferD] }
    });
    assert.strictEqual(launchRes.status, 403);
    assert.strictEqual(launchRes.json.error.code, 'FORBIDDEN');
  });
});

// Note: These tests change database state during execution and clean up in after().
// Run `npm run db:reset` in backend/ to restore the seed database if a run is interrupted.
