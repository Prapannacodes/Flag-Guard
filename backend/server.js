import { createApp } from './app.js';
import { connectDatabase, disconnectDatabase } from './config/db.js';
import { config } from './config/env.js';

async function startServer() {
  if (!config.hasValidJwtSecret) {
    console.warn(
      '[Config Warning] JWT_SECRET is missing or placeholder. Authentication endpoints will reject logins until configured.'
    );
  }

  if (!config.flagsmithUrlValid) {
    console.warn(`[Config Warning] FLAGSMITH_BASE_URL invalid: ${config.flagsmithUrlError}`);
  }

  if (!config.hasFlagsmithKey) {
    console.warn(
      '[Config Warning] FLAGSMITH_API_KEY is missing or placeholder. Flagsmith discovery and flag endpoints will return 503 until configured.'
    );
  }

  await connectDatabase(config.mongodbUri);
  console.log('[Database] Connected to MongoDB.');

  const app = createApp(config);
  const server = app.listen(config.port, () => {
    console.log(`[Server] FlagGuard backend running on http://localhost:${config.port}`);
  });

  const shutdown = async (signal) => {
    console.log(`\n[Server] Received ${signal}. Shutting down gracefully...`);
    server.close(async () => {
      await disconnectDatabase();
      console.log('[Server] Shutdown complete.');
      process.exit(0);
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

startServer().catch((err) => {
  console.error('[Startup Error] Failed to start FlagGuard backend:', err.message);
  process.exit(1);
});
