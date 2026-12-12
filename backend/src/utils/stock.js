import env from '../config/env.js';

const MS_PER_DAY = 86_400_000;

function toUtcMidnightMs(value) {
  if (value instanceof Date) {
    return Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate());
  }
  const str = String(value).slice(0, 10);
  const [year, month, day] = str.split('-').map(Number);
  return Date.UTC(year, month - 1, day);
}

export function daysUntil(dateText, now = new Date()) {
  const targetMs = toUtcMidnightMs(dateText);
  const todayMs = toUtcMidnightMs(now);
  return Math.round((targetMs - todayMs) / MS_PER_DAY);
}

export function batchFlags(expiryDate, nearDays = env.NEAR_EXPIRY_DAYS, now = new Date()) {
  const daysToExpiry = daysUntil(expiryDate, now);
  const isExpired = daysToExpiry < 0;
  const isNearExpiry = !isExpired && daysToExpiry <= nearDays;
  return {
    daysToExpiry,
    isExpired,
    isNearExpiry
  };
}

export function usableAvailable({ conditionStatus, quantity, reservedQuantity = 0, isExpired }) {
  if (conditionStatus === 'Usable' && !isExpired) {
    return Number(quantity) - Number(reservedQuantity);
  }
  return 0;
}

export function stockStatus({ conditionStatus, isExpired, isNearExpiry, isLow }) {
  if (conditionStatus === 'Damaged') return 'Damaged';
  if (conditionStatus === 'Quarantined') return 'Quarantined';
  if (isExpired) return 'Expired';
  if (isNearExpiry) return 'NearExpiry';
  if (isLow) return 'Low';
  return 'OK';
}

export default {
  daysUntil,
  batchFlags,
  usableAvailable,
  stockStatus
};
