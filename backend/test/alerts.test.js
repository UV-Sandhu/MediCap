import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, api, loginAs } from './helpers.js';
import { evaluateStockAlerts } from '../src/services/alertEvaluator.js';
import { createAlertIfNew } from '../src/services/alertService.js';
import { query } from '../src/db/pool.js';

describe('alerts and evaluator', () => {
  let server;
  let baseUrl;
  let adminToken;
  let meeraToken;
  let createdTestAlertId = null;

  before(async () => {
    server = await startServer();
    baseUrl = server.baseUrl;
    adminToken = await loginAs(baseUrl, 'admin@medicap.local');
    meeraToken = await loginAs(baseUrl, 'meera@medicap.local');
  });

  after(async () => {
    if (createdTestAlertId) {
      await query('DELETE FROM alerts WHERE alert_id = ?', [createdTestAlertId]);
    }
    if (server) await server.close();
  });

  it('running evaluateStockAlerts twice in a row creates no duplicates', async () => {
    await evaluateStockAlerts();
    const first = await api(baseUrl, 'GET', '/alerts/count', { token: adminToken });
    assert.strictEqual(first.status, 200);

    await evaluateStockAlerts();
    const second = await api(baseUrl, 'GET', '/alerts/count', { token: adminToken });
    assert.strictEqual(second.status, 200);
    assert.strictEqual(second.json.data.open, first.json.data.open);
    assert.strictEqual(second.json.data.critical, first.json.data.critical);
  });

  it('createAlertIfNew prevents duplicates including NULL keys', async () => {
    const first = await createAlertIfNew({
      alertType: 'Low_Stock',
      severity: 'Info',
      message: 'Synthetic dedup test alert',
      stationId: 5,
      batchId: null,
      transferId: null,
      shipmentId: null
    });
    assert(first && first.alertId);
    createdTestAlertId = first.alertId;

    const dup = await createAlertIfNew({
      alertType: 'Low_Stock',
      severity: 'Info',
      message: 'Synthetic dedup test alert duplicate',
      stationId: 5,
      batchId: null,
      transferId: null,
      shipmentId: null
    });
    assert.strictEqual(dup, null);

    // Clean up test alert immediately so counts stay clean
    await query('DELETE FROM alerts WHERE alert_id = ?', [createdTestAlertId]);
    createdTestAlertId = null;
  });

  it('operator of Station B sees only Station B alerts and shipments stopping there', async () => {
    const { status, json } = await api(baseUrl, 'GET', '/alerts', { token: meeraToken });
    assert.strictEqual(status, 200);
    assert(Array.isArray(json.data));
    assert(json.data.length > 0);
    for (const a of json.data) {
      const okStation = a.stationId === 2;
      const okShipment = a.shipmentId === 1;
      assert(okStation || okShipment, `Unexpected alert ${a.alertId} for Station B`);
    }

    // Station B operator cannot request Station A alerts
    const forbiddenRes = await api(baseUrl, 'GET', '/alerts?stationId=1', { token: meeraToken });
    assert.strictEqual(forbiddenRes.status, 403);
  });

  it('acknowledging an alert lowers open count by one', async () => {
    const testAlert = await createAlertIfNew({
      alertType: 'Pending_Transfer',
      severity: 'Info',
      message: 'Test acknowledge alert',
      stationId: 2,
      transferId: 5
    });
    assert(testAlert);
    createdTestAlertId = testAlert.alertId;

    const beforeCount = await api(baseUrl, 'GET', '/alerts/count', { token: adminToken });
    const ackRes = await api(baseUrl, 'POST', `/alerts/${createdTestAlertId}/acknowledge`, {
      token: meeraToken
    });
    assert.strictEqual(ackRes.status, 200);
    assert.strictEqual(ackRes.json.data.isAcknowledged, true);

    const afterCount = await api(baseUrl, 'GET', '/alerts/count', { token: adminToken });
    assert.strictEqual(afterCount.json.data.open, beforeCount.json.data.open - 1);

    await query('DELETE FROM alerts WHERE alert_id = ?', [createdTestAlertId]);
    createdTestAlertId = null;
  });
});
