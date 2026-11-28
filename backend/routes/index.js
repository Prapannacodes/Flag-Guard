import { Router } from 'express';
import { createHealthController } from '../controllers/healthController.js';
import { createRequireAuth } from '../middleware/authMiddleware.js';
import { createDriftService } from '../services/driftService.js';
import { createEnvironmentService } from '../services/environmentService.js';
import { createDiscoveryService } from '../services/flagsmith/discoveryService.js';
import { createFlagReaderService } from '../services/flagsmith/flagReaderService.js';
import { createFlagWriterService } from '../services/flagsmith/flagWriterService.js';
import { createFlagsmithClient } from '../services/flagsmith/flagsmithClient.js';
import { createPromotionService } from '../services/promotionService.js';
import { createRollbackService } from '../services/rollbackService.js';
import { createSnapshotService } from '../services/snapshotService.js';
import { createAuthRoutes } from './authRoutes.js';
import { createDriftRoutes } from './driftRoutes.js';
import { createEnvironmentRoutes } from './environmentRoutes.js';
import { createFlagRoutes } from './flagRoutes.js';
import { createHealthRoutes } from './healthRoutes.js';
import { createHistoryRoutes } from './historyRoutes.js';
import { createPromotionRoutes } from './promotionRoutes.js';
import { createRollbackRoutes } from './rollbackRoutes.js';
import { createSettingRoutes } from './settingRoutes.js';
import { createSnapshotRoutes } from './snapshotRoutes.js';
import { createUserRoutes } from './userRoutes.js';

export function createApiRouter({
  appConfig,
  healthCtrl,
  requireAuthMiddleware,
  fetchImpl,
  promotionSvc: injectedPromotionSvc,
  rollbackSvc: injectedRollbackSvc,
  snapshotSvc: injectedSnapshotSvc
} = {}) {
  const router = Router();
  const requireAuth = requireAuthMiddleware || createRequireAuth(appConfig);
  const client = createFlagsmithClient(appConfig, fetchImpl);
  const discovery = createDiscoveryService(client);
  const readerService = createFlagReaderService(client, discovery);
  const writerService = createFlagWriterService(client, discovery);
  const envService = createEnvironmentService(discovery, readerService);
  const driftSvc = createDriftService(readerService);
  const snapshotSvc = injectedSnapshotSvc || createSnapshotService();

  const promotionSvc =
    injectedPromotionSvc ||
    createPromotionService({
      readerService,
      writerService,
      discovery,
      snapshotSvc
    });

  const rollbackSvc =
    injectedRollbackSvc ||
    createRollbackService({
      readerService,
      writerService,
      snapshotSvc
    });

  const healthController =
    healthCtrl ||
    createHealthController({
      checkFlagsmith: () => client.checkConnectivity(),
      appConfig
    });

  router.use('/health', createHealthRoutes({ healthController }));
  router.use('/auth', createAuthRoutes({ appConfig, requireAuth }));
  router.use('/users', createUserRoutes({ requireAuth }));
  router.use('/settings', createSettingRoutes({ requireAuth }));
  router.use('/environments', createEnvironmentRoutes({ requireAuth, envService }));
  router.use('/flags', createFlagRoutes({ requireAuth, readerService }));
  router.use('/compare', createDriftRoutes({ requireAuth, driftSvc }));
  router.use('/promotions', createPromotionRoutes({ requireAuth, promotionSvc }));
  router.use('/rollback', createRollbackRoutes({ requireAuth, rollbackSvc }));
  router.use('/snapshots', createSnapshotRoutes({ requireAuth, snapshotSvc }));
  router.use('/history', createHistoryRoutes({ requireAuth }));

  return router;
}
