import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { buildCorsOptions } from './config/cors.js';
import { createApiRateLimiter } from './middlewares/rateLimit.middleware.js';
import { sanitizeRequest } from './middlewares/sanitize.middleware.js';
import { notFoundHandler, errorHandler } from './middlewares/error.middleware.js';
import v1Routes from './routes/v1/index.js';

/**
 * Configures and returns the Express application instance.
 */
export function createApp(env = {}) {
  const app = express();
  const trustProxy =
    env.TRUST_PROXY !== undefined
      ? env.TRUST_PROXY
      : env.NODE_ENV === 'production'
        ? 1
        : false;

  app.set('trust proxy', trustProxy);
  app.use(helmet());
  app.use(cors(buildCorsOptions(env.CORS_ORIGINS)));
  app.use(
    createApiRateLimiter({
      windowMs: env.RATE_LIMIT_WINDOW_MS,
      max: env.RATE_LIMIT_MAX_REQUESTS,
    })
  );

  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true, limit: '1mb' }));
  app.use(cookieParser());
  app.use(sanitizeRequest);

  const apiPrefix = env.API_PREFIX || '/api/v1';
  app.use(apiPrefix, v1Routes);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
