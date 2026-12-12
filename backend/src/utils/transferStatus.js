import { conflict } from './errors.js';

export const ALLOWED = Object.freeze({
  Requested: Object.freeze({
    approve: 'Approved',
    cancel: 'Cancelled'
  }),
  Approved: Object.freeze({
    dispatch: 'Dispatched',
    cancel: 'Cancelled'
  }),
  Dispatched: Object.freeze({
    cancel: 'Cancelled'
  }),
  'In Transit': Object.freeze({
    receive: 'Received'
  }),
  Received: Object.freeze({}),
  Cancelled: Object.freeze({})
});

export function assertTransition(currentStatus, action) {
  const allowedActions = ALLOWED[currentStatus];
  const nextStatus = allowedActions ? allowedActions[action] : undefined;
  if (!nextStatus) {
    throw conflict(
      'INVALID_STATUS_TRANSITION',
      `Cannot ${action} a transfer in status ${currentStatus}`
    );
  }
  return nextStatus;
}

export function parseTransferRef(text) {
  if (text === null || text === undefined) {
    return null;
  }
  const str = String(text).trim();
  if (str === '') {
    return null;
  }

  const match = /^(?:TR-)?(\d+)$/i.exec(str);
  if (!match) {
    return null;
  }

  let id = Number(match[1]);
  if (!Number.isInteger(id) || id <= 0) {
    return null;
  }

  if (id >= 1000) {
    id -= 1000;
  }

  return id > 0 ? id : null;
}

export default {
  ALLOWED,
  assertTransition,
  parseTransferRef
};
