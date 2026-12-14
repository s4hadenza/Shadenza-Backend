import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { getEnv } from '../config/env.js';

const TOKEN_ISSUER = 'shadenza-api';
const TOKEN_TYPES = Object.freeze({
  ACCESS: 'access',
  REFRESH: 'refresh',
});

function resolveAccessConfig(env) {
  const secret = env?.ACCESS_TOKEN_SECRET || env?.JWT_ACCESS_SECRET;
  if (!secret) {
    throw new Error('ACCESS_TOKEN_SECRET is not configured');
  }
  return {
    secret,
    expiresIn: env?.ACCESS_TOKEN_EXPIRES_IN || env?.JWT_ACCESS_EXPIRES_IN || '15m',
  };
}

function resolveRefreshConfig(env) {
  const secret = env?.REFRESH_TOKEN_SECRET || env?.JWT_REFRESH_SECRET;
  if (!secret) {
    throw new Error('REFRESH_TOKEN_SECRET is not configured');
  }
  return {
    secret,
    expiresIn: env?.REFRESH_TOKEN_EXPIRES_IN || env?.JWT_REFRESH_EXPIRES_IN || '7d',
  };
}

/**
 * Generates a signed JWT access token.
 */
export function generateAccessToken(payload, env = getEnv()) {
  const { secret, expiresIn } = resolveAccessConfig(env);
  return jwt.sign(
    {
      ...payload,
      tokenType: TOKEN_TYPES.ACCESS,
    },
    secret,
    {
      expiresIn,
      issuer: TOKEN_ISSUER,
    }
  );
}

/**
 * Verifies a JWT access token and ensures its tokenType is "access".
 */
export function verifyAccessToken(token, env = getEnv()) {
  const { secret } = resolveAccessConfig(env);
  const decoded = jwt.verify(token, secret, { issuer: TOKEN_ISSUER });
  if (!decoded || typeof decoded !== 'object' || decoded.tokenType !== TOKEN_TYPES.ACCESS) {
    const err = new jwt.JsonWebTokenError('Invalid access token type');
    throw err;
  }
  return decoded;
}

/**
 * Generates a signed JWT refresh token.
 */
export function generateRefreshToken(payload, env = getEnv()) {
  const { secret, expiresIn } = resolveRefreshConfig(env);
  return jwt.sign(
    {
      ...payload,
      tokenType: TOKEN_TYPES.REFRESH,
    },
    secret,
    {
      expiresIn,
      issuer: TOKEN_ISSUER,
    }
  );
}

/**
 * Verifies a JWT refresh token and ensures its tokenType is "refresh".
 */
export function verifyRefreshToken(token, env = getEnv()) {
  const { secret } = resolveRefreshConfig(env);
  const decoded = jwt.verify(token, secret, { issuer: TOKEN_ISSUER });
  if (!decoded || typeof decoded !== 'object' || decoded.tokenType !== TOKEN_TYPES.REFRESH) {
    const err = new jwt.JsonWebTokenError('Invalid refresh token type');
    throw err;
  }
  return decoded;
}

/**
 * Generates a cryptographically secure numeric OTP (default 6 digits).
 */
export function generateOtp(length = 6) {
  if (!Number.isInteger(length) || length < 4 || length > 10) {
    throw new Error('OTP length must be an integer between 4 and 10');
  }
  const max = 10 ** length;
  return crypto.randomInt(0, max).toString().padStart(length, '0');
}

/**
 * Computes a SHA-256 hex digest for OTPs or single-use tokens.
 */
export function hashToken(value) {
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error('Value to hash must be a non-empty string');
  }
  return crypto.createHash('sha256').update(value).digest('hex');
}

/**
 * Timing-safe comparison between a raw token/OTP and a stored SHA-256 hex digest.
 */
export function verifyHashedToken(rawValue, storedHash) {
  if (
    typeof rawValue !== 'string' ||
    typeof storedHash !== 'string' ||
    rawValue.length === 0 ||
    storedHash.length === 0
  ) {
    return false;
  }

  const computedHash = hashToken(rawValue);
  const computedBuf = Buffer.from(computedHash, 'hex');
  const storedBuf = Buffer.from(storedHash, 'hex');

  if (computedBuf.length === 0 || computedBuf.length !== storedBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(computedBuf, storedBuf);
}

export function hashOtp(otp) {
  return hashToken(otp);
}

export function verifyOtpHash(otp, storedHash) {
  return verifyHashedToken(otp, storedHash);
}

/**
 * Returns the expiration Date for an OTP based on OTP_EXPIRY_MINUTES.
 */
export function getOtpExpiryDate(env = getEnv()) {
  const minutes = env?.OTP_EXPIRY_MINUTES ?? env?.OTP_EXPIRES_MINUTES ?? 10;
  return new Date(Date.now() + minutes * 60 * 1000);
}

/**
 * Generates a random password reset token, its SHA-256 hash, and expiry timestamp.
 */
export function generatePasswordResetToken(env = getEnv()) {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(rawToken);
  const minutes = env?.RESET_TOKEN_EXPIRY_MINUTES ?? env?.PASSWORD_RESET_EXPIRES_MINUTES ?? 15;
  const expiresAt = new Date(Date.now() + minutes * 60 * 1000);

  return {
    rawToken,
    tokenHash,
    expiresAt,
  };
}

export function hashPasswordResetToken(token) {
  return hashToken(token);
}

export function verifyPasswordResetTokenHash(token, storedHash) {
  return verifyHashedToken(token, storedHash);
}
