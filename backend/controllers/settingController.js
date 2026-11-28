import * as settingService from '../services/settingService.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../views/jsonResponse.js';

export const listEnvironmentSettings = asyncHandler(async (_req, res) => {
  const settings = await settingService.listEnvironmentSettings();
  return sendSuccess(res, { settings });
});

export const updateEnvironmentSetting = asyncHandler(async (req, res) => {
  const setting = await settingService.updateEnvironmentSetting(
    req.params.environmentId,
    req.body,
    req.user
  );
  return sendSuccess(res, { setting });
});
