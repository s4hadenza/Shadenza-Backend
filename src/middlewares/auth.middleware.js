import { getEnv } from '../config/env.js';
import { HTTP_STATUS } from '../constants/httpStatus.js';
import { ACCOUNT_STATUSES, User } from '../models/User.js';
import { ApiError } from '../utils/ApiError.js';
import { ACCESS_COOKIE_NAME } from '../utils/cookies.js';
import { verifyAccessToken } from '../utils/tokens.js';

const SENSITIVE_USER_FIELDS = [
  'passwordHash',
  'emailVerificationOtpHash',
  'emailVerificationOtpExpiresAt',
  'emailVerificationOtpAttempts',
  'emailVerificationOtpLastSentAt',
  'resetPasswordOtpHash',
  'resetPasswordOtpExpiresAt',
  'resetPasswordOtpAttempts',
  'resetPasswordOtpLastSentAt',
  'resetPasswordTokenHash',
  'resetPasswordExpiresAt',
  'refreshTokenHash',
];

/**
 * Strips sensitive authentication fields so req.user is always safe to use downstream.
 */
function toSafeUser(user) {
  const plain = typeof user.toObject === 'function' ? user.toObject() : { ...user };
  for (const field of SENSITIVE_USER_FIELDS) {
    delete plain[field];
  }
  return plain;
}

/**
 * Factory for the authentication middleware, allowing dependency injection in unit tests.
 */
export function createAuthenticateMiddleware({
  verifyToken = verifyAccessToken,
  findUserById = (id) => User.findById(id),
  getEnvConfig = getEnv,
} = {}) {
  return async function authenticate(req, _res, next) {
    try {
      const authHeader = req.headers?.authorization;
      const bearerToken =
        typeof authHeader === 'string' && authHeader.startsWith('Bearer ')
          ? authHeader.slice(7).trim()
          : '';
      const token = req.cookies?.[ACCESS_COOKIE_NAME] || bearerToken;
      if (!token || typeof token !== 'string' || !token.trim()) {
        return next(new ApiError(HTTP_STATUS.UNAUTHORIZED, 'Authentication token missing'));
      }

      let decoded;
      try {
        decoded = verifyToken(token.trim(), getEnvConfig());
      } catch (err) {
        const message =
          err?.name === 'TokenExpiredError' ? 'Access token expired' : 'Invalid access token';
        return next(new ApiError(HTTP_STATUS.UNAUTHORIZED, message));
      }

      const userId = decoded?.sub || decoded?.userId || decoded?.id;
      if (!userId) {
        return next(new ApiError(HTTP_STATUS.UNAUTHORIZED, 'Invalid access token payload'));
      }

      let user;
      try {
        user = await findUserById(userId);
      } catch (dbErr) {
        if (dbErr?.name === 'CastError') {
          return next(new ApiError(HTTP_STATUS.UNAUTHORIZED, 'Invalid access token payload'));
        }
        return next(
          new ApiError(HTTP_STATUS.INTERNAL_SERVER_ERROR, 'Failed to verify authenticated user')
        );
      }

      if (!user) {
        return next(new ApiError(HTTP_STATUS.UNAUTHORIZED, 'Authenticated user not found'));
      }

      if (user.accountStatus === ACCOUNT_STATUSES.BLOCKED) {
        return next(new ApiError(HTTP_STATUS.FORBIDDEN, 'Account is blocked'));
      }

      req.user = toSafeUser(user);
      return next();
    } catch (err) {
      return next(err);
    }
  };
}

/**
 * Verifies the HTTP-only access token cookie, loads the active user from MongoDB,
 * and attaches a sanitized user object to req.user.
 */
export const authenticate = createAuthenticateMiddleware();
