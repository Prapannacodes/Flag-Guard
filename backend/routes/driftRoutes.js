import { Router } from 'express';
import { createDriftController } from '../controllers/driftController.js';
import { requireRole } from '../middleware/authMiddleware.js';
import { validateRequest } from '../middleware/validateRequest.js';
import { compareQuerySchema } from '../utils/validators.js';

export function createDriftRoutes({ requireAuth, driftSvc }) {
  const router = Router();
  const controller = createDriftController(driftSvc);

  router.get(
    '/',
    requireAuth,
    requireRole('admin', 'promoter', 'viewer'),
    validateRequest(compareQuerySchema, 'query'),
    controller.compareEnvironments
  );

  return router;
}
