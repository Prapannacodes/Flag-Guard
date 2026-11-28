import { promotionService as defaultPromotionService } from '../services/promotionService.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../views/jsonResponse.js';

export function createPromotionController(promotionSvc = defaultPromotionService) {
  return {
    listPromotions: asyncHandler(async (req, res) => {
      const { status, page, limit } = req.query;
      const result = await promotionSvc.listPromotions({ status, page, limit });
      return sendSuccess(res, result.items, 200, result.pagination);
    }),

    previewPromotion: asyncHandler(async (req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      const preview = await promotionSvc.previewPromotion(req.body, req.user);
      return sendSuccess(res, preview);
    }),

    applyPromotion: asyncHandler(async (req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      const result = await promotionSvc.applyPromotion(req.body, req.user);
      return sendSuccess(res, result);
    })
  };
}

export const promotionController = createPromotionController();
