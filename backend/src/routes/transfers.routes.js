import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../middleware/validate.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ok } from '../utils/respond.js';
import { listTransfers, getTransferDetail, createTransfer } from '../services/transferService.js';

const router = Router();

const optionalPositiveInt = z.preprocess(
  (v) => (v === '' || v === undefined ? undefined : v),
  z.coerce.number().int().positive().optional()
);

const listTransfersQuerySchema = z.object({
  status: z
    .enum(['Requested', 'Approved', 'Dispatched', 'In Transit', 'Received', 'Cancelled'])
    .optional(),
  active: z.enum(['true', 'false']).optional(),
  direction: z.enum(['Inbound', 'Outbound']).optional(),
  stationId: optionalPositiveInt,
  q: z.string().optional()
});

const createTransferSchema = z.object({
  sourceStationId: z.coerce.number().int().positive().nullable().optional(),
  destinationStationId: z.coerce.number().int().positive(),
  items: z
    .array(
      z.object({
        batchId: z.coerce.number().int().positive(),
        quantity: z.coerce.number().int().positive()
      })
    )
    .min(1)
    .max(20)
    .refine(
      (items) => new Set(items.map((i) => i.batchId)).size === items.length,
      'Duplicate batchId in transfer items'
    )
});

// GET /transfers
router.get(
  '/',
  validate({ query: listTransfersQuerySchema }),
  asyncHandler(async (req, res) => {
    const transfers = await listTransfers(req.user, req.query);
    return ok(res, transfers);
  })
);

// GET /transfers/:id
router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const detail = await getTransferDetail(req.user, req.params.id);
    return ok(res, detail);
  })
);

// POST /transfers
router.post(
  '/',
  validate({ body: createTransferSchema }),
  asyncHandler(async (req, res) => {
    const created = await createTransfer(req.user, req.body);
    return ok(res, created, 201);
  })
);

export default router;
