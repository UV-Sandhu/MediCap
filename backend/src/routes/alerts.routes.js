import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../middleware/validate.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ok } from '../utils/respond.js';
import { listAlerts, countAlerts, acknowledge } from '../services/alertService.js';

const router = Router();

const optionalPositiveInt = z.preprocess(
  (v) => (v === '' || v === undefined ? undefined : v),
  z.coerce.number().int().positive().optional()
);

const listAlertsQuerySchema = z.object({
  status: z.enum(['open', 'all']).optional(),
  type: z
    .enum(['Low_Stock', 'Near_Expiry', 'Pending_Transfer', 'Temperature_Deviation'])
    .optional(),
  severity: z.enum(['Info', 'Warning', 'Critical']).optional(),
  stationId: optionalPositiveInt
});

const countAlertsQuerySchema = z.object({
  stationId: optionalPositiveInt
});

const idParamSchema = z.object({
  id: z.coerce.number().int().positive()
});

// GET /alerts
router.get(
  '/',
  validate({ query: listAlertsQuerySchema }),
  asyncHandler(async (req, res) => {
    const alerts = await listAlerts(req.user, req.query);
    return ok(res, alerts);
  })
);

// GET /alerts/count
router.get(
  '/count',
  validate({ query: countAlertsQuerySchema }),
  asyncHandler(async (req, res) => {
    const counts = await countAlerts(req.user, req.query);
    return ok(res, counts);
  })
);

// POST /alerts/:id/acknowledge
router.post(
  '/:id/acknowledge',
  validate({ params: idParamSchema }),
  asyncHandler(async (req, res) => {
    const alert = await acknowledge(req.user, req.params.id);
    return ok(res, alert);
  })
);

export default router;
