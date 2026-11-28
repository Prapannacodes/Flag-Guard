import { Router } from 'express';
import { createEnvironmentController } from '../controllers/environmentController.js';
import { requireRole } from '../middleware/authMiddleware.js';

export function createEnvironmentRoutes({ requireAuth, envService }) {
  const router = Router();
  const controller = createEnvironmentController(envService);

  router.get('/', requireAuth, requireRole('admin', 'promoter', 'viewer'), controller.getEnvironments);

  return router;
}
