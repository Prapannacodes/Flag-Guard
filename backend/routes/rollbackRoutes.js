import { Router } from 'express';
import { createRollbackController } from '../controllers/rollbackController.js';
import { requireRole } from '../middleware/authMiddleware.js';
import { createRateLimiter } from '../middleware/rateLimitMiddleware.js';
import { validateRequest } from '../middleware/validateRequest.js';
import { rollbackBodySchema, snapshotIdParamSchema } from '../utils/validators.js';

export function createRollbackRoutes({ requireAuth, rollbackSvc }) {
  const router = Router();
  const controller = createRollbackController(rollbackSvc);
  const rollbackLimiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 30,
    message: 'Too many rollback requests. Please wait a moment before retrying.'
  });

  router.post(
    '/:snapshotId',
    requireAuth,
    requireRole('admin', 'promoter'),
    rollbackLimiter,
    validateRequest(snapshotIdParamSchema, 'params'),
    validateRequest(rollbackBodySchema),
    controller.rollbackSnapshot
  );

  return router;
}
