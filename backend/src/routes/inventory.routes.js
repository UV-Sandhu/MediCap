import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../middleware/validate.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ok } from '../utils/respond.js';
import {
  listInventory,
  receiveStock,
  adjustStock,
  changeCondition,
  listSettings,
  upsertSetting,
  listTransactions
} from '../services/inventoryService.js';

const router = Router();

const optionalPositiveInt = z.preprocess(
  (v) => (v === '' || v === undefined ? undefined : v),
  z.coerce.number().int().positive().optional()
);

const conditionEnum = z.enum(['Usable', 'Quarantined', 'Damaged']);

const listInventoryQuerySchema = z.object({
  stationId: optionalPositiveInt,
  medicineId: optionalPositiveInt,
  status: z.enum(['OK', 'Low', 'NearExpiry', 'Expired', 'Quarantined', 'Damaged']).optional(),
  q: z.string().optional()
});

const receiveSchema = z.object({
  stationId: z.coerce.number().int().positive(),
  batchId: z.coerce.number().int().positive(),
  quantity: z.coerce.number().int().positive(),
  notes: z.string().trim().max(255).nullable().optional()
});

const adjustSchema = z.object({
  stationId: z.coerce.number().int().positive(),
  batchId: z.coerce.number().int().positive(),
  conditionStatus: conditionEnum,
  delta: z.coerce.number().int().refine((n) => n !== 0, 'Delta must be a non-zero integer'),
  notes: z.string().trim().min(1, 'Reason notes are required').max(255)
});

const conditionSchema = z
  .object({
    stationId: z.coerce.number().int().positive(),
    batchId: z.coerce.number().int().positive(),
    from: conditionEnum,
    to: conditionEnum,
    quantity: z.coerce.number().int().positive(),
    notes: z.string().trim().max(255).nullable().optional()
  })
  .refine((data) => data.from !== data.to, {
    message: 'Source and target condition statuses must differ',
    path: ['to']
  });

// GET /inventory
router.get(
  '/',
  validate({ query: listInventoryQuerySchema }),
  asyncHandler(async (req, res) => {
    const rows = await listInventory(req.user, req.query);
    return ok(res, rows);
  })
);

// POST /inventory/receive
router.post(
  '/receive',
  validate({ body: receiveSchema }),
  asyncHandler(async (req, res) => {
    const row = await receiveStock(req.user, req.body);
    return ok(res, row);
  })
);

// POST /inventory/adjust
router.post(
  '/adjust',
  validate({ body: adjustSchema }),
  asyncHandler(async (req, res) => {
    const row = await adjustStock(req.user, req.body);
    return ok(res, row);
  })
);

const settingsQuerySchema = z.object({
  stationId: optionalPositiveInt
});

const putSettingsSchema = z.object({
  stationId: z.coerce.number().int().positive(),
  medicineId: z.coerce.number().int().positive(),
  minimumStock: z.coerce.number().int().min(0)
});

const transactionsQuerySchema = z.object({
  stationId: optionalPositiveInt,
  batchId: optionalPositiveInt,
  limit: z.preprocess(
    (v) => (v === '' || v === undefined ? undefined : v),
    z.coerce.number().int().min(1).max(200).optional()
  )
});

// POST /inventory/condition
router.post(
  '/condition',
  validate({ body: conditionSchema }),
  asyncHandler(async (req, res) => {
    const result = await changeCondition(req.user, req.body);
    return ok(res, result);
  })
);

// GET /inventory/settings
router.get(
  '/settings',
  validate({ query: settingsQuerySchema }),
  asyncHandler(async (req, res) => {
    const settings = await listSettings(req.user, req.query);
    return ok(res, settings);
  })
);

// PUT /inventory/settings
router.put(
  '/settings',
  validate({ body: putSettingsSchema }),
  asyncHandler(async (req, res) => {
    const saved = await upsertSetting(req.user, req.body);
    return ok(res, saved);
  })
);

// GET /inventory/transactions
router.get(
  '/transactions',
  validate({ query: transactionsQuerySchema }),
  asyncHandler(async (req, res) => {
    const transactions = await listTransactions(req.user, req.query);
    return ok(res, transactions);
  })
);

export default router;
