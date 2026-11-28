import { environmentService as defaultEnvironmentService } from '../services/environmentService.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../views/jsonResponse.js';

export function createEnvironmentController(envService = defaultEnvironmentService) {
  return {
    getEnvironments: asyncHandler(async (_req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      const result = await envService.listConnectedEnvironments();

      return sendSuccess(res, {
        count: result.environments.length,
        organisations: result.organisations,
        environments: result.environments,
        lastSyncedAt: result.lastSyncedAt,
        hasPartialFailures: result.hasPartialFailures,
        failedCount: result.failedCount
      });
    })
  };
}

export const environmentController = createEnvironmentController();
