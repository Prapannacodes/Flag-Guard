import { driftService as defaultDriftService } from '../services/driftService.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../views/jsonResponse.js';

export function createDriftController(driftSvc = defaultDriftService) {
  return {
    compareEnvironments: asyncHandler(async (req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      const result = await driftSvc.compareEnvironments(req.query);
      return sendSuccess(res, result);
    })
  };
}

export const driftController = createDriftController();
