import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { daysUntil, batchFlags, usableAvailable, stockStatus } from '../src/utils/stock.js';

describe('stock utilities', () => {
  const fixedNow = new Date('2026-11-14T10:30:00.000Z');

  describe('daysUntil', () => {
    it('returns 0 when expiry date is today (UTC)', () => {
      assert.strictEqual(daysUntil('2026-11-14', fixedNow), 0);
    });

    it('returns -1 when expiry date was yesterday', () => {
      assert.strictEqual(daysUntil('2026-11-13', fixedNow), -1);
    });

    it('returns 30 when expiry date is 30 days ahead', () => {
      assert.strictEqual(daysUntil('2026-12-14', fixedNow), 30);
    });

    it('returns 31 when expiry date is 31 days ahead', () => {
      assert.strictEqual(daysUntil('2026-12-15', fixedNow), 31);
    });

    it('handles Date objects as well as YYYY-MM-DD strings', () => {
      assert.strictEqual(daysUntil(new Date('2026-11-20T00:00:00.000Z'), fixedNow), 6);
    });
  });

  describe('batchFlags', () => {
    it('marks yesterday as expired and not near expiry', () => {
      assert.deepStrictEqual(batchFlags('2026-11-13', 30, fixedNow), {
        daysToExpiry: -1,
        isExpired: true,
        isNearExpiry: false
      });
    });

    it('marks today as not expired and near expiry', () => {
      assert.deepStrictEqual(batchFlags('2026-11-14', 30, fixedNow), {
        daysToExpiry: 0,
        isExpired: false,
        isNearExpiry: true
      });
    });

    it('marks 30 days ahead as near expiry when window is 30', () => {
      assert.deepStrictEqual(batchFlags('2026-12-14', 30, fixedNow), {
        daysToExpiry: 30,
        isExpired: false,
        isNearExpiry: true
      });
    });

    it('marks 31 days ahead as neither expired nor near expiry when window is 30', () => {
      assert.deepStrictEqual(batchFlags('2026-12-15', 30, fixedNow), {
        daysToExpiry: 31,
        isExpired: false,
        isNearExpiry: false
      });
    });
  });

  describe('usableAvailable', () => {
    it('returns quantity minus reservedQuantity for usable non-expired stock', () => {
      assert.strictEqual(
        usableAvailable({
          conditionStatus: 'Usable',
          quantity: 120,
          reservedQuantity: 20,
          isExpired: false
        }),
        100
      );
    });

    it('returns 0 for expired usable stock', () => {
      assert.strictEqual(
        usableAvailable({
          conditionStatus: 'Usable',
          quantity: 40,
          reservedQuantity: 0,
          isExpired: true
        }),
        0
      );
    });

    it('returns 0 for Quarantined or Damaged stock', () => {
      assert.strictEqual(
        usableAvailable({
          conditionStatus: 'Quarantined',
          quantity: 5,
          reservedQuantity: 0,
          isExpired: false
        }),
        0
      );
      assert.strictEqual(
        usableAvailable({
          conditionStatus: 'Damaged',
          quantity: 4,
          reservedQuantity: 0,
          isExpired: false
        }),
        0
      );
    });
  });

  describe('stockStatus', () => {
    it('prioritizes Damaged over everything else', () => {
      assert.strictEqual(
        stockStatus({
          conditionStatus: 'Damaged',
          isExpired: true,
          isNearExpiry: true,
          isLow: true
        }),
        'Damaged'
      );
    });

    it('prioritizes Quarantined over Expired, NearExpiry, Low', () => {
      assert.strictEqual(
        stockStatus({
          conditionStatus: 'Quarantined',
          isExpired: true,
          isNearExpiry: true,
          isLow: true
        }),
        'Quarantined'
      );
    });

    it('prioritizes Expired over NearExpiry and Low', () => {
      assert.strictEqual(
        stockStatus({
          conditionStatus: 'Usable',
          isExpired: true,
          isNearExpiry: false,
          isLow: true
        }),
        'Expired'
      );
    });

    it('prioritizes NearExpiry over Low', () => {
      assert.strictEqual(
        stockStatus({
          conditionStatus: 'Usable',
          isExpired: false,
          isNearExpiry: true,
          isLow: true
        }),
        'NearExpiry'
      );
    });

    it('returns Low when usable, not expired, not near expiry, and isLow is true', () => {
      assert.strictEqual(
        stockStatus({
          conditionStatus: 'Usable',
          isExpired: false,
          isNearExpiry: false,
          isLow: true
        }),
        'Low'
      );
    });

    it('returns OK when no flags are set', () => {
      assert.strictEqual(
        stockStatus({
          conditionStatus: 'Usable',
          isExpired: false,
          isNearExpiry: false,
          isLow: false
        }),
        'OK'
      );
    });
  });
});
