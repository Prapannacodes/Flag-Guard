import { Router } from 'express';
import { createSnapshotController } from '../controllers/snapshotController.js';
import { requireRole } from '../middleware/authMiddleware.js';
import { validateRequest } from '../middleware/validateRequest.js';
import { snapshotIdParamSchema, snapshotsQuerySchema } from '../utils/validators.js';

export function createSnapshotRoutes({ requireAuth, snapshotSvc }) {
  const router = Router();
  const controller = createSnapshotController(snapshotSvc);

  router.use(requireAuth, requireRole('admin', 'promoter', 'viewer'));
  router.get('/', validateRequest(snapshotsQuerySchema, 'query'), controller.listSnapshots);
  router.get(
    '/:snapshotId',
    validateRequest(snapshotIdParamSchema, 'params'),
    controller.getSnapshot
  );

  return router;
}
