import { Router } from 'express';
import { z } from 'zod';
import { requireRole } from '../middleware/roles.js';
import { validate } from '../middleware/validate.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ok } from '../utils/respond.js';
import { getSimState, startSim, stopSim, setSimSpeed } from '../services/simService.js';

const router = Router();

const speedBodySchema = z.object({
  speed: z.coerce
    .number()
    .int()
    .refine((v) => v === 1 || v === 10 || v === 60 || v === 300, {
      message: 'speed must be one of 1, 10, 60, or 300'
    })
});

router.get(
  '/state',
  asyncHandler(async (req, res) => {
    return ok(res, getSimState());
  })
);

router.post(
  '/start',
  requireRole('Admin'),
  asyncHandler(async (req, res) => {
    return ok(res, startSim());
  })
);

router.post(
  '/stop',
  requireRole('Admin'),
  asyncHandler(async (req, res) => {
    return ok(res, stopSim());
  })
);

router.post(
  '/speed',
  requireRole('Admin'),
  validate({ body: speedBodySchema }),
  asyncHandler(async (req, res) => {
    return ok(res, setSimSpeed(req.body.speed));
  })
);

export default router;
