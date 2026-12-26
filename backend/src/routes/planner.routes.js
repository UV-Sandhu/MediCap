import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { requireRole } from '../middleware/roles.js';
import { validate } from '../middleware/validate.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ok } from '../utils/respond.js';
import { previewPlan } from '../services/plannerService.js';

const router = Router();

router.use(requireAuth);
router.use(requireRole('Admin', 'Operator'));

const previewBodySchema = z.object({
  transferIds: z.array(z.coerce.number().int().positive()).min(1).max(20),
  truckId: z.coerce.number().int().positive().optional(),
  maxDetourPercent: z.coerce.number().min(0).max(200).optional().default(25)
});

router.post(
  ['/preview', '/planner/preview'],
  validate({ body: previewBodySchema }),
  asyncHandler(async (req, res) => {
    const plan = await previewPlan(req.user, req.body);
    return ok(res, plan);
  })
);

export default router;
