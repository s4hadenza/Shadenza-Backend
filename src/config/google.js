import { OAuth2Client } from 'google-auth-library';
import { HTTP_STATUS } from '../constants/httpStatus.js';
import { ApiError } from '../utils/ApiError.js';
import { logger } from '../utils/logger.js';
import { getEnv } from './env.js';

const VALID_GOOGLE_ISSUERS = new Set(['accounts.google.com', 'https://accounts.google.com']);

/**
 * Creates a Google OAuth2Client configured with GOOGLE_CLIENT_ID.
 */
export function createGoogleOAuthClient(clientId) {
  if (!clientId || typeof clientId !== 'string' || !clientId.trim()) {
    throw new ApiError(
      HTTP_STATUS.SERVICE_UNAVAILABLE,
      'Google authentication is not configured'
    );
  }
  return new OAuth2Client(clientId.trim());
}

/**
 * Factory for Google ID token verification, supporting dependency injection in tests.
 */
export function createGoogleTokenVerifier({
  clientFactory = createGoogleOAuthClient,
  getEnvConfig = getEnv,
} = {}) {
  return async function verifyGoogleIdToken(idToken, envOverride) {
    if (!idToken || typeof idToken !== 'string' || !idToken.trim()) {
      throw new ApiError(HTTP_STATUS.BAD_REQUEST, 'Google ID token is required');
    }

    const env = envOverride || getEnvConfig();
    const clientId = env?.GOOGLE_CLIENT_ID?.trim();
    if (!clientId) {
      throw new ApiError(
        HTTP_STATUS.SERVICE_UNAVAILABLE,
        'Google authentication is not configured'
      );
    }

    const client = clientFactory(clientId);

    let payload;
    try {
      const ticket = await client.verifyIdToken({
        idToken: idToken.trim(),
        audience: clientId,
      });
      payload = ticket.getPayload();
    } catch (err) {
      logger.warn('Google ID token verification failed', {
        reason: err?.message || 'Unknown verification error',
      });
      throw new ApiError(HTTP_STATUS.UNAUTHORIZED, 'Invalid or expired Google ID token');
    }

    if (!payload || typeof payload !== 'object') {
      throw new ApiError(HTTP_STATUS.UNAUTHORIZED, 'Invalid Google token payload');
    }

    if (payload.aud !== clientId) {
      throw new ApiError(HTTP_STATUS.UNAUTHORIZED, 'Google token audience mismatch');
    }

    if (!VALID_GOOGLE_ISSUERS.has(payload.iss)) {
      throw new ApiError(HTTP_STATUS.UNAUTHORIZED, 'Invalid Google token issuer');
    }

    const nowSeconds = Math.floor(Date.now() / 1000);
    if (typeof payload.exp === 'number' && payload.exp <= nowSeconds) {
      throw new ApiError(HTTP_STATUS.UNAUTHORIZED, 'Google ID token has expired');
    }

    if (!payload.sub || !payload.email || payload.email_verified !== true) {
      throw new ApiError(
        HTTP_STATUS.UNAUTHORIZED,
        'Google account email must be verified'
      );
    }

    return {
      googleId: String(payload.sub),
      email: String(payload.email).trim().toLowerCase(),
      emailVerified: true,
      fullName: typeof payload.name === 'string' ? payload.name.trim() : '',
      picture: typeof payload.picture === 'string' ? payload.picture.trim() : null,
    };
  };
}

/**
 * Verifies a Google ID token and returns trusted user profile claims.
 */
export const verifyGoogleIdToken = createGoogleTokenVerifier();
