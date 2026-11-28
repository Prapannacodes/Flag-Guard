import { rollbackService as defaultRollbackService } from '../services/rollbackService.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../views/jsonResponse.js';

export function createRollbackController(rollbackSvc = defaultRollbackService) {
  return {
    rollbackSnapshot: asyncHandler(async (req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      const result = await rollbackSvc.rollbackSnapshot(
        req.params.snapshotId,
        req.body,
        req.user
      );
      return sendSuccess(res, result);
    })
  };
}

export const rollbackController = createRollbackController();
