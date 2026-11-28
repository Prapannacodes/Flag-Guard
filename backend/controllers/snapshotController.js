import { snapshotService as defaultSnapshotService } from '../services/snapshotService.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../views/jsonResponse.js';

export function createSnapshotController(snapshotSvc = defaultSnapshotService) {
  return {
    listSnapshots: asyncHandler(async (req, res) => {
      const { page, limit, environmentId } = req.query;
      const result = await snapshotSvc.listSnapshots({
        page,
        limit,
        environmentId
      });
      return sendSuccess(res, result.items, 200, result.pagination);
    }),

    getSnapshot: asyncHandler(async (req, res) => {
      const snapshot = await snapshotSvc.getSnapshotById(req.params.snapshotId);
      return sendSuccess(res, snapshot);
    })
  };
}

export const snapshotController = createSnapshotController();
