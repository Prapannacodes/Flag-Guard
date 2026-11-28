import { Router } from 'express';
import { createFlagController } from '../controllers/flagController.js';
import { requireRole } from '../middleware/authMiddleware.js';
import { validateRequest } from '../middleware/validateRequest.js';
import { environmentIdParamSchema } from '../utils/validators.js';

export function createFlagRoutes({ requireAuth, readerService }) {
  const router = Router();
  const controller = createFlagController(readerService);

  router.get(
    '/:environmentId',
    requireAuth,
    requireRole('admin', 'promoter', 'viewer'),
    validateRequest(environmentIdParamSchema, 'params'),
    controller.getEnvironmentFlags
  );

  return router;
}
