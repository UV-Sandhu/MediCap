import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../middleware/validate.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ok } from '../utils/respond.js';
import { getDashboardSummary } from '../services/dashboardService.js';

const router = Router();

const optionalPositiveInt = z.preprocess(
  (v) => (v === '' || v === undefined ? undefined : v),
  z.coerce.number().int().positive().optional()
);

const summaryQuerySchema = z.object({
  stationId: optionalPositiveInt
});

// GET /dashboard/summary
router.get(
  '/summary',
  validate({ query: summaryQuerySchema }),
  asyncHandler(async (req, res) => {
    const summary = await getDashboardSummary(req.user, req.query);
    return ok(res, summary);
  })
);

export default router;
