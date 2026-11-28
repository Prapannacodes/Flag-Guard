import cors from 'cors';
import express from 'express';
import { config } from './config/env.js';
import { verifyCsrf } from './middleware/csrfMiddleware.js';
import { createErrorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { createApiRouter } from './routes/index.js';

export function createApp(appConfig = config, dependencies = {}) {
  const app = express();

  app.disable('x-powered-by');

  // Baseline security headers
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.use(
    cors({
      origin: appConfig.frontendOrigin,
      credentials: true,
      methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'X-CSRF-Token']
    })
  );

  app.use(express.json({ limit: '1mb' }));
  app.use('/api', verifyCsrf);

  const apiRouter = createApiRouter({
    appConfig,
    healthCtrl: dependencies.healthController,
    requireAuthMiddleware: dependencies.requireAuth,
    fetchImpl: dependencies.fetchImpl,
    promotionSvc: dependencies.promotionService,
    rollbackSvc: dependencies.rollbackService,
    snapshotSvc: dependencies.snapshotService
  });

  app.use('/api', apiRouter);
  app.use(notFoundHandler);
  app.use(createErrorHandler(appConfig));

  return app;
}
