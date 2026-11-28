import { getActivityHistory } from '../services/historyService.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../views/jsonResponse.js';

export const getHistory = asyncHandler(async (req, res) => {
  const result = await getActivityHistory(req.query);
  return sendSuccess(res, result.items, 200, result.pagination);
});
