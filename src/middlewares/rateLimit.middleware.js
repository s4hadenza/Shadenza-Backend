import rateLimit from 'express-rate-limit';

/**
 * General API rate limiter.
 */
export function createApiRateLimiter({ windowMs = 15 * 60 * 1000, max = 100 } = {}) {
  return rateLimit({
    windowMs,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      success: false,
      statusCode: 429,
      message: 'Too many requests, please try again later.',
    },
  });
}

/**
 * Stricter rate limiter for authentication endpoints.
 */
export function createAuthRateLimiter({
  windowMs = 15 * 60 * 1000,
  max = 25,
  skipSuccessfulRequests = false,
} = {}) {
  return rateLimit({
    windowMs,
    max,
    skipSuccessfulRequests,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      success: false,
      statusCode: 429,
      message: 'Too many authentication attempts, please try again later.',
    },
  });
}
