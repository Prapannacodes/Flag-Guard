import { Router } from 'express';
import { createAuthController } from '../controllers/authController.js';
import { createRateLimiter } from '../middleware/rateLimitMiddleware.js';
import { validateRequest } from '../middleware/validateRequest.js';
import { loginSchema } from '../utils/validators.js';

export function createAuthRoutes({ appConfig, requireAuth }) {
  const router = Router();
  const controller = createAuthController(appConfig);
  const loginLimiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 20,
    message: 'Too many login attempts. Please wait a minute and try again.'
  });

  router.post('/login', loginLimiter, validateRequest(loginSchema), controller.login);
  router.post('/logout', requireAuth, controller.logout);
  router.get('/me', requireAuth, controller.getCurrentUser);
  router.get('/csrf', requireAuth, controller.issueCsrfToken);

  return router;
}
