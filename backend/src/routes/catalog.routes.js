import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../middleware/validate.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ok } from '../utils/respond.js';
import { requireRole } from '../middleware/roles.js';
import {
  listStorageTypes,
  listMedicines,
  getMedicineById,
  createMedicine,
  updateMedicine,
  listBatches,
  createBatch
} from '../services/catalogService.js';

const router = Router();

const listMedicinesQuerySchema = z.object({
  q: z.string().optional(),
  category: z.string().optional()
});

const idParamSchema = z.object({
  id: z.coerce.number().int().positive()
});

const createMedicineSchema = z.object({
  medicineName: z.string().trim().min(1).max(100),
  category: z.string().trim().min(1).max(50),
  manufacturer: z.string().trim().min(1).max(80),
  description: z.string().trim().max(255).nullable().optional(),
  storageTypeId: z.coerce.number().int().positive()
});

const updateMedicineSchema = z.object({
  medicineName: z.string().trim().min(1).max(100).optional(),
  category: z.string().trim().min(1).max(50).optional(),
  manufacturer: z.string().trim().min(1).max(80).optional(),
  description: z.string().trim().max(255).nullable().optional(),
  storageTypeId: z.coerce.number().int().positive().optional()
});

const dateStringSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be in YYYY-MM-DD format')
  .refine((val) => {
    const [y, m, d] = val.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
  }, 'Invalid calendar date');

const listBatchesQuerySchema = z.object({
  medicineId: z.coerce.number().int().positive().optional()
});

const createBatchSchema = z
  .object({
    medicineId: z.coerce.number().int().positive(),
    batchNumber: z.string().trim().min(1).max(40),
    manufacturingDate: dateStringSchema,
    expiryDate: dateStringSchema
  })
  .refine((data) => data.expiryDate > data.manufacturingDate, {
    message: 'Expiry date must be strictly after manufacturing date',
    path: ['expiryDate']
  });

// GET /storage-types
router.get(
  '/storage-types',
  asyncHandler(async (req, res) => {
    const storageTypes = await listStorageTypes();
    return ok(res, storageTypes);
  })
);

// GET /medicines
router.get(
  '/medicines',
  validate({ query: listMedicinesQuerySchema }),
  asyncHandler(async (req, res) => {
    const medicines = await listMedicines(req.query);
    return ok(res, medicines);
  })
);

// GET /medicines/:id
router.get(
  '/medicines/:id',
  validate({ params: idParamSchema }),
  asyncHandler(async (req, res) => {
    const medicine = await getMedicineById(req.params.id);
    return ok(res, medicine);
  })
);

// POST /medicines - Admin only
router.post(
  '/medicines',
  requireRole('Admin'),
  validate({ body: createMedicineSchema }),
  asyncHandler(async (req, res) => {
    const created = await createMedicine(req.body);
    return ok(res, created, 201);
  })
);

// PATCH /medicines/:id - Admin only
router.patch(
  '/medicines/:id',
  requireRole('Admin'),
  validate({ params: idParamSchema, body: updateMedicineSchema }),
  asyncHandler(async (req, res) => {
    const updated = await updateMedicine(req.params.id, req.body);
    return ok(res, updated);
  })
);

// GET /batches
router.get(
  '/batches',
  validate({ query: listBatchesQuerySchema }),
  asyncHandler(async (req, res) => {
    const batches = await listBatches(req.query);
    return ok(res, batches);
  })
);

// POST /batches - Admin or Operator
router.post(
  '/batches',
  requireRole('Admin', 'Operator'),
  validate({ body: createBatchSchema }),
  asyncHandler(async (req, res) => {
    const created = await createBatch(req.body);
    return ok(res, created, 201);
  })
);

export default router;
