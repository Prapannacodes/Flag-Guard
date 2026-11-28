import { Router } from 'express';
import * as userController from '../controllers/userController.js';
import { requireRole } from '../middleware/authMiddleware.js';
import { validateRequest } from '../middleware/validateRequest.js';
import { createUserSchema, updateUserSchema, userIdParamSchema } from '../utils/validators.js';

export function createUserRoutes({ requireAuth }) {
  const router = Router();

  router.use(requireAuth, requireRole('admin'));
  router.get('/', userController.listUsers);
  router.post('/', validateRequest(createUserSchema), userController.createUser);
  router.patch(
    '/:id',
    validateRequest(userIdParamSchema, 'params'),
    validateRequest(updateUserSchema),
    userController.updateUser
  );

  return router;
}
