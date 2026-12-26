import { Router } from 'express';
import { z } from 'zod';
import { requireRole } from '../middleware/roles.js';
import { validate } from '../middleware/validate.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ok } from '../utils/respond.js';
import { listTrucks, createTruck, updateTruck } from '../services/truckService.js';

const router = Router();

const idParamSchema = z.object({
  id: z.coerce.number().int().positive()
});

const createTruckSchema = z.object({
  plateNumber: z.string().trim().min(1).max(20),
  capacityUnits: z.coerce.number().int().positive(),
  hasRefrigeration: z.boolean(),
  homeStationId: z.coerce.number().int().positive()
});

const updateTruckSchema = z.object({
  status: z.enum(['Idle', 'Maintenance']).optional(),
  capacityUnits: z.coerce.number().int().positive().optional(),
  hasRefrigeration: z.boolean().optional()
});

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const trucks = await listTrucks();
    return ok(res, trucks);
  })
);

router.post(
  '/',
  requireRole('Admin'),
  validate({ body: createTruckSchema }),
  asyncHandler(async (req, res) => {
    const truck = await createTruck(req.body);
    return ok(res, truck, 201);
  })
);

router.patch(
  '/:id',
  requireRole('Admin'),
  validate({ params: idParamSchema, body: updateTruckSchema }),
  asyncHandler(async (req, res) => {
    const truck = await updateTruck(req.params.id, req.body);
    return ok(res, truck);
  })
);

export default router;
