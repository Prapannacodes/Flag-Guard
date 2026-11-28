import { flagReaderService as defaultFlagReaderService } from '../services/flagsmith/flagReaderService.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../views/jsonResponse.js';

export function createFlagController(readerService = defaultFlagReaderService) {
  return {
    getEnvironmentFlags: asyncHandler(async (req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      const { environmentId } = req.params;
      const result = await readerService.getNormalizedFlagsForEnvironment(environmentId);

      return sendSuccess(res, result);
    })
  };
}

export const flagController = createFlagController();
