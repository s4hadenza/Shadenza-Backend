import { getEnv } from '../config/env.js';

export const ACCESS_COOKIE_NAME = 'shadenza_access_token';
export const REFRESH_COOKIE_NAME = 'shadenza_refresh_token';

const DURATION_UNITS_MS = Object.freeze({
  ms: 1,
  s: 1000,
  m: 60 * 1000,
  h: 60 * 60 * 1000,
  d: 24 * 60 * 60 * 1000,
});

/**
 * Parses a JWT-style duration string (e.g. "15m", "7d") or number into milliseconds.
 */
export function parseDurationToMs(value, fallbackMs) {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return value;
  }
  if (typeof value !== 'string') {
    return fallbackMs;
  }

  const trimmed = value.trim();
  const match = /^(\d+)(ms|s|m|h|d)?$/i.exec(trimmed);
  if (!match) {
    return fallbackMs;
  }

  const amount = Number(match[1]);
  const unit = (match[2] || 's').toLowerCase();
  const multiplier = DURATION_UNITS_MS[unit];
  if (!Number.isFinite(amount) || amount <= 0 || !multiplier) {
    return fallbackMs;
  }

  return amount * multiplier;
}

function buildBaseCookieOptions(env = getEnv()) {
  const isProduction = env.NODE_ENV === 'production';
  const secure = isProduction ? true : Boolean(env.COOKIE_SECURE);
  const sameSite = env.COOKIE_SAME_SITE || (isProduction ? 'none' : 'lax');

  const options = {
    httpOnly: true,
    secure,
    sameSite,
  };

  if (env.COOKIE_DOMAIN && env.COOKIE_DOMAIN !== 'localhost') {
    options.domain = env.COOKIE_DOMAIN;
  }

  return options;
}

/**
 * Cookie options for the short-lived HTTP-only access token.
 */
export function getAccessCookieOptions(env = getEnv()) {
  return {
    ...buildBaseCookieOptions(env),
    path: '/',
    maxAge: parseDurationToMs(env.ACCESS_TOKEN_EXPIRES_IN, 15 * 60 * 1000),
  };
}

/**
 * Cookie options for the refresh token, scoped to the auth routes.
 */
export function getRefreshCookieOptions(env = getEnv()) {
  const apiPrefix = env.API_PREFIX || '/api/v1';
  return {
    ...buildBaseCookieOptions(env),
    path: `${apiPrefix}/auth`,
    maxAge: parseDurationToMs(env.REFRESH_TOKEN_EXPIRES_IN, 7 * 24 * 60 * 60 * 1000),
  };
}

/**
 * Options for clearing the access token cookie (without maxAge).
 */
export function getClearAccessCookieOptions(env = getEnv()) {
  const { maxAge: _maxAge, ...clearOptions } = getAccessCookieOptions(env);
  return clearOptions;
}

/**
 * Options for clearing the refresh token cookie (without maxAge).
 */
export function getClearRefreshCookieOptions(env = getEnv()) {
  const { maxAge: _maxAge, ...clearOptions } = getRefreshCookieOptions(env);
  return clearOptions;
}

/**
 * Sets both access and refresh HTTP-only cookies on the response.
 */
export function setAuthCookies(res, { accessToken, refreshToken }, env = getEnv()) {
  if (accessToken) {
    res.cookie(ACCESS_COOKIE_NAME, accessToken, getAccessCookieOptions(env));
  }
  if (refreshToken) {
    res.cookie(REFRESH_COOKIE_NAME, refreshToken, getRefreshCookieOptions(env));
  }
}

/**
 * Clears both access and refresh HTTP-only cookies on the response.
 */
export function clearAuthCookies(res, env = getEnv()) {
  res.clearCookie(ACCESS_COOKIE_NAME, getClearAccessCookieOptions(env));
  res.clearCookie(REFRESH_COOKIE_NAME, getClearRefreshCookieOptions(env));
}
