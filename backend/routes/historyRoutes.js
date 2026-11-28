import { Router } from 'express';
import { getHistory } from '../controllers/historyController.js';
import { requireRole } from '../middleware/authMiddleware.js';
import { validateRequest } from '../middleware/validateRequest.js';
import { historyQuerySchema } from '../utils/validators.js';

export function createHistoryRoutes({ requireAuth }) {
  const router = Router();

  router.get(
    '/',
    requireAuth,
    requireRole('admin', 'promoter', 'viewer'),
    validateRequest(historyQuerySchema, 'query'),
    getHistory
  );

  return router;
}
