import { Router } from 'express';
import * as settingController from '../controllers/settingController.js';
import { requireRole } from '../middleware/authMiddleware.js';
import { validateRequest } from '../middleware/validateRequest.js';
import {
  environmentIdParamSchema,
  updateEnvironmentSettingSchema
} from '../utils/validators.js';

export function createSettingRoutes({ requireAuth }) {
  const router = Router();

  router.use(requireAuth, requireRole('admin'));
  router.get('/environments', settingController.listEnvironmentSettings);
  router.patch(
    '/environments/:environmentId',
    validateRequest(environmentIdParamSchema, 'params'),
    validateRequest(updateEnvironmentSettingSchema),
    settingController.updateEnvironmentSetting
  );

  return router;
}
