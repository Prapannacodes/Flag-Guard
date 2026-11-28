import { getDatabaseStatus } from '../config/db.js';
import { config } from '../config/env.js';
import { flagsmithClient } from '../services/flagsmith/flagsmithClient.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../views/jsonResponse.js';

export function createHealthController(
  {
    getDbStatus = getDatabaseStatus,
    checkFlagsmith = () => flagsmithClient.checkConnectivity(),
    appConfig = config
  } = {}
) {
  return {
    getHealth: asyncHandler(async (_req, res) => {
      const database = getDbStatus();
      const flagsmith = await checkFlagsmith();
      const overallHealthy = database.connected && flagsmith.reachable;

      return sendSuccess(res, {
        service: 'flagguard-backend',
        status: overallHealthy ? 'ok' : 'degraded',
        environment: appConfig.nodeEnv,
        timestamp: new Date().toISOString(),
        dependencies: {
          database,
          flagsmith
        }
      });
    })
  };
}

export const healthController = createHealthController();
