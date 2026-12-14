import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getEnv } from './config/env.js';
import { connectDB, disconnectDatabase } from './config/db.js';
import { createApp } from './app.js';
import { logger } from './utils/logger.js';

/**
 * Builds an idempotent graceful shutdown handler for HTTP server and MongoDB cleanup.
 */
export function createShutdownHandler({
  server,
  disconnect = disconnectDatabase,
  log = logger,
  exit = (code) => process.exit(code),
  timeoutMs = 10000,
} = {}) {
  let isShuttingDown = false;

  return async function shutdown(signalOrReason, exitCode = 0, err = null) {
    if (isShuttingDown) {
      return;
    }
    isShuttingDown = true;

    if (err) {
      log.error(`Fatal error (${signalOrReason})`, {
        message: err?.message || 'Unexpected error',
      });
    } else {
      log.info(`Received ${signalOrReason}, starting graceful shutdown`);
    }

    const forceTimer = setTimeout(() => {
      log.error('Graceful shutdown timed out, forcing exit');
      exit(1);
    }, timeoutMs);
    if (typeof forceTimer.unref === 'function') {
      forceTimer.unref();
    }

    try {
      if (server && typeof server.close === 'function') {
        await new Promise((resolve) => {
          server.close((closeErr) => {
            if (closeErr) {
              log.error('Error closing HTTP server', { message: closeErr.message });
            }
            resolve();
          });
        });
      }
      await disconnect();
      clearTimeout(forceTimer);
      exit(exitCode);
    } catch (shutdownErr) {
      clearTimeout(forceTimer);
      log.error('Error during graceful shutdown', {
        message: shutdownErr?.message || 'Shutdown error',
      });
      exit(1);
    }
  };
}

export async function startServer() {
  const env = getEnv();
  await connectDB(env.MONGODB_URI);

  const app = createApp(env);
  const server = app.listen(env.PORT, () => {
    logger.info(`SHADENZA backend listening on port ${env.PORT} (${env.NODE_ENV})`);
  });

  const shutdown = createShutdownHandler({ server });

  process.on('SIGINT', () => shutdown('SIGINT', 0));
  process.on('SIGTERM', () => shutdown('SIGTERM', 0));
  process.on('unhandledRejection', (reason) => {
    const err = reason instanceof Error ? reason : new Error(String(reason));
    shutdown('unhandledRejection', 1, err);
  });
  process.on('uncaughtException', (err) => {
    shutdown('uncaughtException', 1, err);
  });

  return server;
}

const isDirectEntry =
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectEntry) {
  startServer().catch((err) => {
    logger.error('Failed to start SHADENZA backend', { message: err.message });
    process.exit(1);
  });
}
