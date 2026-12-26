import { Router } from 'express';
import { z } from 'zod';
import { requireRole } from '../middleware/roles.js';
import { validate } from '../middleware/validate.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ok } from '../utils/respond.js';
import { listShipments, getShipmentDetail, cancelShipment } from '../services/shipmentService.js';

const router = Router();

const idParamSchema = z.object({
  id: z.coerce.number().int().positive()
});

const listQuerySchema = z.object({
  status: z.enum(['Planned', 'Loading', 'In Transit', 'Completed', 'Cancelled']).optional()
});

router.get(
  '/',
  validate({ query: listQuerySchema }),
  asyncHandler(async (req, res) => {
    const shipments = await listShipments(req.user, req.query);
    return ok(res, shipments);
  })
);

router.get(
  '/:id',
  validate({ params: idParamSchema }),
  asyncHandler(async (req, res) => {
    const shipment = await getShipmentDetail(req.user, req.params.id);
    return ok(res, shipment);
  })
);

router.post(
  '/:id/cancel',
  requireRole('Admin'),
  validate({ params: idParamSchema }),
  asyncHandler(async (req, res) => {
    const shipment = await cancelShipment(req.user, req.params.id);
    return ok(res, shipment);
  })
);

export default router;
