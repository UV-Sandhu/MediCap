/**
 * S9: Repeatable live demo script for MediCap's route planner and truck engine.
 *
 * Usage:
 *   node scripts/demoScenario.js
 *
 * Optional env vars:
 *   API_BASE_URL=http://localhost:4000/api
 *   DEMO_POLL_MS=2000
 *   DEMO_MAX_POLLS=300
 *
 * Note: At the default SIM_SPEED=60 the full A -> B -> C trip takes ~5 real minutes
 * (loading 15 + A->B 86 + unloading 15 + B->C 162.5 + unloading 15 = 293.5 sim min
 * / 60 sim sec per real sec ≈ 294 real seconds).
 */
import { pool, query, withTransaction } from '../src/db/pool.js';

const BASE = process.env.API_BASE_URL || 'http://localhost:4000/api';
const POLL_MS = Number(process.env.DEMO_POLL_MS) || 2000;
const MAX_POLLS = Number(process.env.DEMO_MAX_POLLS) || 300;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(method, path, { token, body } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  const json = await res.json().catch(() => null);
  return { status: res.status, json };
}

async function approveAndDispatch(token, transferId, batchId, quantity) {
  const appRes = await api('POST', `/transfers/${transferId}/approve`, { token });
  const dspRes =
    appRes.status === 200
      ? await api('POST', `/transfers/${transferId}/dispatch`, { token })
      : null;

  if (appRes.status === 200 && dspRes?.status === 200) {
    return;
  }

  // Fallback when Track 1 BE17/BE18 endpoints are not merged yet (Doc 02 Rule 5)
  console.log(
    `  [note] Approve/dispatch API unavailable (${appRes.status}); simulating BE17/BE18 in SQL for TR-${1000 + transferId}`
  );
  await withTransaction(async (conn) => {
    await conn.query(
      `UPDATE transfers
       SET approved_by = 1, status = 'Dispatched', dispatch_date = UTC_TIMESTAMP()
       WHERE transfer_id = ?`,
      [transferId]
    );
    await conn.query(
      `UPDATE inventory
       SET reserved_quantity = reserved_quantity + ?
       WHERE station_id = 1 AND batch_id = ? AND condition_status = 'Usable'`,
      [quantity, batchId]
    );
    await conn.query(
      `INSERT INTO transfer_status_history (transfer_id, status, changed_by, changed_at)
       VALUES (?, 'Approved', 1, UTC_TIMESTAMP()),
              (?, 'Dispatched', 1, UTC_TIMESTAMP())`,
      [transferId, transferId]
    );
  });
}

async function main() {
  console.log('=== MediCap Live Demo Scenario ===');
  console.log(`API: ${BASE}`);

  // 1. Login as admin
  const loginRes = await api('POST', '/auth/login', {
    body: { identifier: 'admin@medicap.local', password: 'Password@123' }
  });
  if (loginRes.status !== 200) {
    throw new Error(`Admin login failed (${loginRes.status}): ${JSON.stringify(loginRes.json)}`);
  }
  const token = loginRes.json.data.token;
  console.log('Logged in as System Admin.');

  // 2. Create, approve and dispatch Insulin A->B and Hepatitis B A->C
  const trBRes = await api('POST', '/transfers', {
    token,
    body: {
      sourceStationId: 1,
      destinationStationId: 2,
      items: [{ batchId: 4, quantity: 20 }]
    }
  });
  if (trBRes.status !== 201) {
    throw new Error(`Create transfer A->B failed (${trBRes.status}): ${JSON.stringify(trBRes.json)}`);
  }
  const trBId = trBRes.json.data.transferId;
  await approveAndDispatch(token, trBId, 4, 20);
  console.log(`Dispatched TR-${1000 + trBId}: Insulin Glargine (20 units) A -> B`);

  const trCRes = await api('POST', '/transfers', {
    token,
    body: {
      sourceStationId: 1,
      destinationStationId: 3,
      items: [{ batchId: 6, quantity: 30 }]
    }
  });
  if (trCRes.status !== 201) {
    throw new Error(`Create transfer A->C failed (${trCRes.status}): ${JSON.stringify(trCRes.json)}`);
  }
  const trCId = trCRes.json.data.transferId;
  await approveAndDispatch(token, trCId, 6, 30);
  console.log(`Dispatched TR-${1000 + trCId}: Hepatitis B Vaccine (30 units) A -> C`);

  // 3. Preview with only transfer C (smart stop at B should be suggested!)
  console.log(`\nCalling POST /planner/preview for [TR-${1000 + trCId}] only...`);
  const prevRes = await api('POST', '/planner/preview', {
    token,
    body: { transferIds: [trCId] }
  });
  if (prevRes.status !== 200) {
    throw new Error(`Preview failed (${prevRes.status}): ${JSON.stringify(prevRes.json)}`);
  }
  const plan = prevRes.json.data;
  console.log(`Planned truck: ${plan.truck ? `${plan.truck.plateNumber} (id=${plan.truck.truckId})` : 'NONE'}`);
  console.log(`Total distance: ${plan.totalDistanceKm} km | Est. trip minutes: ${plan.estimatedMinutes}`);
  console.log(`Suggested smart-stop transfers: ${plan.suggestedTransferIds.map((id) => `TR-${1000 + id}`).join(', ') || 'none'}`);
  for (const s of plan.stops) {
    const del = s.deliveries.map((d) => `${d.code} (${d.units}u)`).join(', ') || '-';
    console.log(`  Stop ${s.sequence} [${s.role}] ${s.stationName} | +${s.distanceFromPreviousKm} km | ETA ${s.etaMinutesFromStart}m | Drop: ${del}`);
  }

  // 4. Launch shipment with all included transfers
  console.log(`\nLaunching shipment with included transfers: ${plan.includedTransferIds.map((id) => `TR-${1000 + id}`).join(', ')}...`);
  const launchRes = await api('POST', '/shipments/launch', {
    token,
    body: {
      transferIds: plan.includedTransferIds,
      truckId: plan.truck?.truckId
    }
  });
  if (launchRes.status !== 201) {
    throw new Error(`Launch failed (${launchRes.status}): ${JSON.stringify(launchRes.json)}`);
  }
  const shipment = launchRes.json.data;
  console.log(`Shipment #${shipment.shipmentId} launched (status=${shipment.status}, truck=${shipment.truck.plateNumber}).`);

  // 5. Poll GET /sim/state every POLL_MS until shipment completes
  console.log(`\nPolling GET /sim/state every ${POLL_MS}ms...`);
  const lastStates = new Map();
  let lastShipStatus = shipment.status;

  for (let i = 0; i < MAX_POLLS; i++) {
    const stateRes = await api('GET', '/sim/state', { token });
    if (stateRes.status === 200) {
      const sim = stateRes.json.data;
      for (const t of sim.trucks) {
        const prev = lastStates.get(t.truckId);
        if (prev !== t.state) {
          console.log(`>>> STATUS CHANGE: Truck ${t.plateNumber} ${prev ?? 'INIT'} -> ${t.state}`);
          lastStates.set(t.truckId, t.state);
        }
        const nextStop = t.nextStopStationName ?? t.nextStopStationId ?? '-';
        const eta = t.etaSeconds !== null ? `${t.etaSeconds}s` : '-';
        const amb = t.ambientTempC !== null ? `${t.ambientTempC}C` : '-';
        const cargo = t.cargoTempC !== null ? `${t.cargoTempC}C (${t.tempStatus})` : '-';
        if (t.truckId === shipment.truck.truckId || t.state !== 'IDLE') {
          console.log(
            `  [tick ${sim.tickCount}] ${t.plateNumber} | ${t.state} | (${t.latitude.toFixed(4)}, ${t.longitude.toFixed(4)}) | next=${nextStop} | ETA=${eta} | amb=${amb} | cargo=${cargo}`
          );
        }
      }
    }

    const [row] = await query('SELECT status FROM shipments WHERE shipment_id = ?', [shipment.shipmentId]);
    if (row && row.status !== lastShipStatus) {
      console.log(`>>> SHIPMENT #${shipment.shipmentId} STATUS: ${lastShipStatus} -> ${row.status}`);
      lastShipStatus = row.status;
    }
    if (row?.status === 'Completed') {
      console.log(`\n=== Shipment #${shipment.shipmentId} COMPLETED! ===`);
      break;
    }

    await sleep(POLL_MS);
  }
}

main()
  .catch((err) => {
    console.error('Demo failed:', err.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
