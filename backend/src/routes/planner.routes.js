import { Router } from 'express';
import { z } from 'zod';
import { requireRole } from '../middleware/roles.js';
import { validate } from '../middleware/validate.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ok } from '../utils/respond.js';
import { previewPlan, launchShipment } from '../services/plannerService.js';

const router = Router();

const previewBodySchema = z.object({
  transferIds: z.array(z.coerce.number().int().positive()).min(1).max(20),
  truckId: z.coerce.number().int().positive().optional(),
  maxDetourPercent: z.coerce.number().min(0).max(200).optional().default(25)
});

const launchBodySchema = z.object({
  transferIds: z.array(z.coerce.number().int().positive()).min(1).max(20),
  truckId: z.coerce.number().int().positive().optional()
});

router.post(
  '/planner/preview',
  requireRole('Admin', 'Operator'),
  validate({ body: previewBodySchema }),
  asyncHandler(async (req, res) => {
    const plan = await previewPlan(req.user, req.body);
    return ok(res, plan);
  })
);

router.post(
  '/shipments/launch',
  requireRole('Admin', 'Operator'),
  validate({ body: launchBodySchema }),
  asyncHandler(async (req, res) => {
    const shipment = await launchShipment(req.user, req.body);
    return ok(res, shipment, 201);
  })
);

export default router;
