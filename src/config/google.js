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

/**
 * Factory for Google OAuth2 access token verification (used by custom Continue with Google button).
 * Strictly checks `tokeninfo` audience against GOOGLE_CLIENT_ID to prevent token substitution.
 */
export function createGoogleAccessTokenVerifier({
  fetchImpl = globalThis.fetch,
  getEnvConfig = getEnv,
} = {}) {
  return async function verifyGoogleAccessToken(accessToken, envOverride) {
    if (!accessToken || typeof accessToken !== 'string' || !accessToken.trim()) {
      throw new ApiError(HTTP_STATUS.BAD_REQUEST, 'Google access token is required');
    }

    const env = envOverride || getEnvConfig();
    const clientId = env?.GOOGLE_CLIENT_ID?.trim();
    if (!clientId) {
      throw new ApiError(
        HTTP_STATUS.SERVICE_UNAVAILABLE,
        'Google authentication is not configured'
      );
    }

    if (typeof fetchImpl !== 'function') {
      throw new ApiError(HTTP_STATUS.SERVICE_UNAVAILABLE, 'Google verification service unavailable');
    }

    const trimmedToken = accessToken.trim();
    let tokenInfo;
    try {
      const tokenInfoRes = await fetchImpl(
        `https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(trimmedToken)}`,
        { method: 'GET', signal: AbortSignal.timeout(10000) }
      );
      tokenInfo = await tokenInfoRes.json().catch(() => null);
      if (!tokenInfoRes.ok || !tokenInfo || typeof tokenInfo !== 'object') {
        throw new ApiError(HTTP_STATUS.UNAUTHORIZED, 'Invalid or expired Google access token');
      }
    } catch (err) {
      if (err instanceof ApiError) throw err;
      logger.warn('Google access token verification failed', {
        reason: err?.message || 'Unknown tokeninfo error',
      });
      throw new ApiError(HTTP_STATUS.UNAUTHORIZED, 'Invalid or expired Google access token');
    }

    const audience = String(tokenInfo.aud || tokenInfo.azp || '').trim();
    if (audience !== clientId) {
      throw new ApiError(HTTP_STATUS.UNAUTHORIZED, 'Google token audience mismatch');
    }

    const expiresIn = Number(tokenInfo.expires_in);
    if (!Number.isFinite(expiresIn) || expiresIn <= 0) {
      throw new ApiError(HTTP_STATUS.UNAUTHORIZED, 'Google access token has expired');
    }

    const isEmailVerified =
      tokenInfo.email_verified === true || tokenInfo.email_verified === 'true';
    if (!tokenInfo.sub || !tokenInfo.email || !isEmailVerified) {
      throw new ApiError(
        HTTP_STATUS.UNAUTHORIZED,
        'Google account email must be verified'
      );
    }

    let fullName = '';
    let picture = null;
    try {
      const userInfoRes = await fetchImpl('https://www.googleapis.com/oauth2/v3/userinfo', {
        method: 'GET',
        headers: { Authorization: `Bearer ${trimmedToken}` },
        signal: AbortSignal.timeout(10000),
      });
      if (userInfoRes.ok) {
        const userInfo = await userInfoRes.json().catch(() => null);
        if (userInfo && typeof userInfo === 'object') {
          if (userInfo.sub && String(userInfo.sub) !== String(tokenInfo.sub)) {
            throw new ApiError(HTTP_STATUS.UNAUTHORIZED, 'Google token subject mismatch');
          }
          fullName = typeof userInfo.name === 'string' ? userInfo.name.trim() : '';
          picture = typeof userInfo.picture === 'string' ? userInfo.picture.trim() : null;
        }
      }
    } catch (err) {
      if (err instanceof ApiError) throw err;
    }

    return {
      googleId: String(tokenInfo.sub),
      email: String(tokenInfo.email).trim().toLowerCase(),
      emailVerified: true,
      fullName,
      picture,
    };
  };
}

export const verifyGoogleAccessToken = createGoogleAccessTokenVerifier();
