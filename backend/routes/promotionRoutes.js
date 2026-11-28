import { Router } from 'express';
import { createPromotionController } from '../controllers/promotionController.js';
import { requireRole } from '../middleware/authMiddleware.js';
import { createRateLimiter } from '../middleware/rateLimitMiddleware.js';
import { validateRequest } from '../middleware/validateRequest.js';
import {
  promotionApplySchema,
  promotionPreviewSchema,
  promotionsQuerySchema
} from '../utils/validators.js';

export function createPromotionRoutes({ requireAuth, promotionSvc }) {
  const router = Router();
  const controller = createPromotionController(promotionSvc);
  const mutationLimiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 40,
    message: 'Too many promotion requests. Please wait a moment before retrying.'
  });

  router.get(
    '/',
    requireAuth,
    requireRole('admin', 'promoter', 'viewer'),
    validateRequest(promotionsQuerySchema, 'query'),
    controller.listPromotions
  );
  router.post(
    '/preview',
    requireAuth,
    requireRole('admin', 'promoter'),
    mutationLimiter,
    validateRequest(promotionPreviewSchema),
    controller.previewPromotion
  );
  router.post(
    '/apply',
    requireAuth,
    requireRole('admin', 'promoter'),
    mutationLimiter,
    validateRequest(promotionApplySchema),
    controller.applyPromotion
  );

  return router;
}
