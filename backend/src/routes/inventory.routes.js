import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../middleware/validate.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ok } from '../utils/respond.js';
import { listInventory } from '../services/inventoryService.js';

const router = Router();

const optionalPositiveInt = z.preprocess(
  (v) => (v === '' || v === undefined ? undefined : v),
  z.coerce.number().int().positive().optional()
);

const listInventoryQuerySchema = z.object({
  stationId: optionalPositiveInt,
  medicineId: optionalPositiveInt,
  status: z.enum(['OK', 'Low', 'NearExpiry', 'Expired', 'Quarantined', 'Damaged']).optional(),
  q: z.string().optional()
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

export default router;
