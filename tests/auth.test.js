import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { createAuthRateLimiter } from '../src/middlewares/rateLimit.middleware.js';
import { parseEnv } from '../src/config/env.js';
import { HTTP_STATUS } from '../src/constants/httpStatus.js';
import { ROLES } from '../src/constants/roles.js';
import { createAuthenticateMiddleware } from '../src/middlewares/auth.middleware.js';
import { ACCOUNT_STATUSES } from '../src/models/User.js';
import { ApiError } from '../src/utils/ApiError.js';
import {
  ACCESS_COOKIE_NAME,
  REFRESH_COOKIE_NAME,
  clearAuthCookies,
  getAccessCookieOptions,
  getClearAccessCookieOptions,
  getClearRefreshCookieOptions,
  getRefreshCookieOptions,
  setAuthCookies,
} from '../src/utils/cookies.js';
import {
  generateAccessToken,
  generateOtp,
  generatePasswordResetToken,
  generateRefreshToken,
  getOtpExpiryDate,
  hashOtp,
  hashPasswordResetToken,
  verifyAccessToken,
  verifyOtpHash,
  verifyPasswordResetTokenHash,
  verifyRefreshToken,
} from '../src/utils/tokens.js';

const testEnv = Object.freeze({
  NODE_ENV: 'test',
  API_PREFIX: '/api/v1',
  ACCESS_TOKEN_SECRET: 'test_access_secret_key_that_is_at_least_32_characters_long',
  REFRESH_TOKEN_SECRET: 'test_refresh_secret_key_that_is_at_least_32_characters_long',
  ACCESS_TOKEN_EXPIRES_IN: '15m',
  REFRESH_TOKEN_EXPIRES_IN: '7d',
  OTP_EXPIRES_MINUTES: 10,
  PASSWORD_RESET_EXPIRES_MINUTES: 15,
  COOKIE_SECURE: false,
  COOKIE_SAME_SITE: 'lax',
  COOKIE_DOMAIN: 'localhost',
});

test('env.parseEnv supports ACCESS_TOKEN_*, OTP_EXPIRY_MINUTES, and RESET_TOKEN_EXPIRY_MINUTES', () => {
  const parsed = parseEnv({
    MONGODB_URI: 'mongodb://localhost:27017/shadenza_test',
    ACCESS_TOKEN_SECRET: testEnv.ACCESS_TOKEN_SECRET,
    REFRESH_TOKEN_SECRET: testEnv.REFRESH_TOKEN_SECRET,
    ACCESS_TOKEN_EXPIRES_IN: '20m',
    REFRESH_TOKEN_EXPIRES_IN: '14d',
    OTP_EXPIRY_MINUTES: '12',
    RESET_TOKEN_EXPIRY_MINUTES: '25',
  });

  assert.equal(parsed.ACCESS_TOKEN_SECRET, testEnv.ACCESS_TOKEN_SECRET);
  assert.equal(parsed.REFRESH_TOKEN_SECRET, testEnv.REFRESH_TOKEN_SECRET);
  assert.equal(parsed.ACCESS_TOKEN_EXPIRES_IN, '20m');
  assert.equal(parsed.REFRESH_TOKEN_EXPIRES_IN, '14d');
  assert.equal(parsed.OTP_EXPIRY_MINUTES, 12);
  assert.equal(parsed.RESET_TOKEN_EXPIRY_MINUTES, 25);
});

test('tokens: generates and verifies valid access and refresh tokens', () => {
  const payload = { sub: '507f1f77bcf86cd799439011', role: ROLES.STUDENT };

  const accessToken = generateAccessToken(payload, testEnv);
  const refreshToken = generateRefreshToken(payload, testEnv);

  const decodedAccess = verifyAccessToken(accessToken, testEnv);
  const decodedRefresh = verifyRefreshToken(refreshToken, testEnv);

  assert.equal(decodedAccess.sub, payload.sub);
  assert.equal(decodedAccess.role, payload.role);
  assert.equal(decodedAccess.tokenType, 'access');

  assert.equal(decodedRefresh.sub, payload.sub);
  assert.equal(decodedRefresh.tokenType, 'refresh');
});

test('tokens: rejects invalid tokens and cross-type token usage', () => {
  const payload = { sub: '507f1f77bcf86cd799439011', role: ROLES.STUDENT };
  const accessToken = generateAccessToken(payload, testEnv);
  const refreshToken = generateRefreshToken(payload, testEnv);

  assert.throws(() => verifyAccessToken('not.a.valid.jwt', testEnv), jwt.JsonWebTokenError);
  assert.throws(() => verifyAccessToken(refreshToken, testEnv), jwt.JsonWebTokenError);
  assert.throws(() => verifyRefreshToken(accessToken, testEnv), jwt.JsonWebTokenError);
});

test('tokens: rejects expired access and refresh tokens', () => {
  const expiredAccess = jwt.sign(
    { sub: '507f1f77bcf86cd799439011', tokenType: 'access' },
    testEnv.ACCESS_TOKEN_SECRET,
    { expiresIn: -10, issuer: 'shadenza-api' }
  );
  const expiredRefresh = jwt.sign(
    { sub: '507f1f77bcf86cd799439011', tokenType: 'refresh' },
    testEnv.REFRESH_TOKEN_SECRET,
    { expiresIn: -10, issuer: 'shadenza-api' }
  );

  assert.throws(() => verifyAccessToken(expiredAccess, testEnv), jwt.TokenExpiredError);
  assert.throws(() => verifyRefreshToken(expiredRefresh, testEnv), jwt.TokenExpiredError);
});

test('tokens: generates, hashes, and timing-safe verifies OTP and reset tokens', () => {
  const otp = generateOtp();
  assert.match(otp, /^\d{6}$/);

  const otpHash = hashOtp(otp);
  assert.notEqual(otpHash, otp);
  assert.equal(verifyOtpHash(otp, otpHash), true);
  assert.equal(verifyOtpHash('000000', otpHash), otp === '000000');
  assert.equal(verifyOtpHash(otp, 'invalid-hex-hash'), false);

  const otpExpiry = getOtpExpiryDate(testEnv);
  assert.ok(otpExpiry instanceof Date);
  assert.ok(otpExpiry.getTime() > Date.now());

  const { rawToken, tokenHash, expiresAt } = generatePasswordResetToken(testEnv);
  assert.equal(rawToken.length, 64);
  assert.equal(tokenHash, hashPasswordResetToken(rawToken));
  assert.equal(verifyPasswordResetTokenHash(rawToken, tokenHash), true);
  assert.equal(verifyPasswordResetTokenHash('wrong-token', tokenHash), false);
  assert.ok(expiresAt.getTime() > Date.now());
});

test('cookies: builds secure dev/prod options and sets/clears auth cookies', () => {
  const devAccessOpts = getAccessCookieOptions(testEnv);
  assert.equal(devAccessOpts.httpOnly, true);
  assert.equal(devAccessOpts.secure, false);
  assert.equal(devAccessOpts.sameSite, 'lax');
  assert.equal(devAccessOpts.path, '/');
  assert.equal(devAccessOpts.maxAge, 15 * 60 * 1000);

  const prodEnv = {
    ...testEnv,
    NODE_ENV: 'production',
    COOKIE_SECURE: true,
    COOKIE_SAME_SITE: 'none',
    COOKIE_DOMAIN: '.shadenza.example.com',
  };
  const prodRefreshOpts = getRefreshCookieOptions(prodEnv);
  assert.equal(prodRefreshOpts.httpOnly, true);
  assert.equal(prodRefreshOpts.secure, true);
  assert.equal(prodRefreshOpts.sameSite, 'none');
  assert.equal(prodRefreshOpts.path, '/api/v1/auth');
  assert.equal(prodRefreshOpts.domain, '.shadenza.example.com');
  assert.equal(prodRefreshOpts.maxAge, 7 * 24 * 60 * 60 * 1000);

  assert.equal('maxAge' in getClearAccessCookieOptions(prodEnv), false);
  assert.equal('maxAge' in getClearRefreshCookieOptions(prodEnv), false);

  const setCalls = [];
  const clearCalls = [];
  const mockRes = {
    cookie(name, val, opts) {
      setCalls.push({ name, val, opts });
    },
    clearCookie(name, opts) {
      clearCalls.push({ name, opts });
    },
  };

  setAuthCookies(mockRes, { accessToken: 'acc', refreshToken: 'ref' }, testEnv);
  assert.equal(setCalls.length, 2);
  assert.equal(setCalls[0].name, ACCESS_COOKIE_NAME);
  assert.equal(setCalls[1].name, REFRESH_COOKIE_NAME);

  clearAuthCookies(mockRes, testEnv);
  assert.equal(clearCalls.length, 2);
  assert.equal(clearCalls[0].name, ACCESS_COOKIE_NAME);
  assert.equal(clearCalls[1].name, REFRESH_COOKIE_NAME);
});

test('auth.middleware: rejects missing access cookie with 401 ApiError', async () => {
  const authenticate = createAuthenticateMiddleware({
    getEnvConfig: () => testEnv,
    findUserById: async () => {
      throw new Error('DB should not be queried when cookie is missing');
    },
  });

  let nextArg = null;
  await authenticate({ cookies: {} }, {}, (err) => {
    nextArg = err;
  });

  assert.ok(nextArg instanceof ApiError);
  assert.equal(nextArg.statusCode, HTTP_STATUS.UNAUTHORIZED);
});

test('auth.middleware: rejects invalid and expired access tokens with 401 ApiError', async () => {
  const authenticate = createAuthenticateMiddleware({
    getEnvConfig: () => testEnv,
    findUserById: async () => {
      throw new Error('DB should not be queried for invalid token');
    },
  });

  let invalidErr = null;
  await authenticate(
    { cookies: { [ACCESS_COOKIE_NAME]: 'invalid.jwt.token' } },
    {},
    (err) => {
      invalidErr = err;
    }
  );
  assert.ok(invalidErr instanceof ApiError);
  assert.equal(invalidErr.statusCode, HTTP_STATUS.UNAUTHORIZED);

  const expiredToken = jwt.sign(
    { sub: '507f1f77bcf86cd799439011', tokenType: 'access' },
    testEnv.ACCESS_TOKEN_SECRET,
    { expiresIn: -5, issuer: 'shadenza-api' }
  );

  let expiredErr = null;
  await authenticate(
    { cookies: { [ACCESS_COOKIE_NAME]: expiredToken } },
    {},
    (err) => {
      expiredErr = err;
    }
  );
  assert.ok(expiredErr instanceof ApiError);
  assert.equal(expiredErr.statusCode, HTTP_STATUS.UNAUTHORIZED);
  assert.equal(expiredErr.message, 'Access token expired');
});

test('auth.middleware: rejects blocked accounts with 403 ApiError', async () => {
  const userId = '507f1f77bcf86cd799439011';
  const accessToken = generateAccessToken({ sub: userId, role: ROLES.STUDENT }, testEnv);

  const authenticate = createAuthenticateMiddleware({
    getEnvConfig: () => testEnv,
    findUserById: async (id) => ({
      _id: id,
      email: 'blocked@example.com',
      role: ROLES.STUDENT,
      accountStatus: ACCOUNT_STATUSES.BLOCKED,
    }),
  });

  const req = { cookies: { [ACCESS_COOKIE_NAME]: accessToken } };
  let nextArg = null;
  await authenticate(req, {}, (err) => {
    nextArg = err;
  });

  assert.ok(nextArg instanceof ApiError);
  assert.equal(nextArg.statusCode, HTTP_STATUS.FORBIDDEN);
  assert.equal(req.user, undefined);
});

test('auth.middleware: rejects deleted or nonexistent user with 401 ApiError', async () => {
  const userId = '507f1f77bcf86cd799439011';
  const accessToken = generateAccessToken({ sub: userId, role: ROLES.STUDENT }, testEnv);

  const authenticate = createAuthenticateMiddleware({
    getEnvConfig: () => testEnv,
    findUserById: async () => null,
  });

  const req = { cookies: { [ACCESS_COOKIE_NAME]: accessToken } };
  let nextArg = null;
  await authenticate(req, {}, (err) => {
    nextArg = err;
  });

  assert.ok(nextArg instanceof ApiError);
  assert.equal(nextArg.statusCode, HTTP_STATUS.UNAUTHORIZED);
  assert.equal(nextArg.message, 'Authenticated user not found');
  assert.equal(req.user, undefined);
});

test('auth.middleware: handles database errors safely with 500 ApiError', async () => {
  const userId = '507f1f77bcf86cd799439011';
  const accessToken = generateAccessToken({ sub: userId, role: ROLES.STUDENT }, testEnv);

  const authenticate = createAuthenticateMiddleware({
    getEnvConfig: () => testEnv,
    findUserById: async () => {
      throw new Error('MongoNetworkError');
    },
  });

  const req = { cookies: { [ACCESS_COOKIE_NAME]: accessToken } };
  let nextArg = null;
  await authenticate(req, {}, (err) => {
    nextArg = err;
  });

  assert.ok(nextArg instanceof ApiError);
  assert.equal(nextArg.statusCode, HTTP_STATUS.INTERNAL_SERVER_ERROR);
  assert.equal(req.user, undefined);
});

test('auth.middleware: attaches safe active user to req.user without sensitive fields', async () => {
  const userId = '507f1f77bcf86cd799439011';
  const accessToken = generateAccessToken({ sub: userId, role: ROLES.STUDENT }, testEnv);
  const activeUser = {
    _id: userId,
    fullName: 'Test Student',
    email: 'student@example.com',
    role: ROLES.STUDENT,
    accountStatus: ACCOUNT_STATUSES.ACTIVE,
    passwordHash: 'hashed-secret-should-be-stripped',
    emailVerificationOtpHash: 'otp-hash-should-be-stripped',
    resetPasswordTokenHash: 'reset-hash-should-be-stripped',
  };

  const authenticate = createAuthenticateMiddleware({
    getEnvConfig: () => testEnv,
    findUserById: async (id) => {
      assert.equal(id, userId);
      return activeUser;
    },
  });

  const req = { cookies: { [ACCESS_COOKIE_NAME]: accessToken } };
  let nextArg = 'not-called';
  await authenticate(req, {}, (err) => {
    nextArg = err;
  });

  assert.equal(nextArg, undefined);
  assert.equal(req.user._id, userId);
  assert.equal(req.user.email, 'student@example.com');
  assert.equal('passwordHash' in req.user, false);
  assert.equal('emailVerificationOtpHash' in req.user, false);
  assert.equal('resetPasswordTokenHash' in req.user, false);
});

test('auth.middleware: accepts Authorization Bearer token fallback when cookie is absent', async () => {
  const userId = '507f1f77bcf86cd799439011';
  const accessToken = generateAccessToken({ sub: userId, role: ROLES.STUDENT }, testEnv);
  const authenticate = createAuthenticateMiddleware({
    getEnvConfig: () => testEnv,
    findUserById: async () => ({
      _id: userId,
      fullName: 'Safari Student',
      email: 'safari@example.com',
      role: ROLES.STUDENT,
      accountStatus: ACCOUNT_STATUSES.ACTIVE,
    }),
  });

  const req = {
    cookies: {},
    headers: { authorization: `Bearer ${accessToken}` },
  };
  let nextArg = 'not-called';
  await authenticate(req, {}, (err) => {
    nextArg = err;
  });

  assert.equal(nextArg, undefined);
  assert.equal(req.user._id, userId);
});

test('rateLimit.middleware: skipSuccessfulRequests ignores 200s while blocking brute-force 401s with 429', async () => {
  const app = express();
  app.use(express.json());
  app.post(
    '/auth-check',
    createAuthRateLimiter({ windowMs: 60000, max: 2, skipSuccessfulRequests: true }),
    (req, res) => {
      if (req.body?.ok) {
        return res.status(HTTP_STATUS.OK).json({ success: true });
      }
      return res.status(HTTP_STATUS.UNAUTHORIZED).json({ success: false });
    }
  );

  for (let i = 0; i < 4; i += 1) {
    const okRes = await request(app).post('/auth-check').send({ ok: true });
    assert.equal(okRes.statusCode, HTTP_STATUS.OK);
  }

  const fail1 = await request(app).post('/auth-check').send({ ok: false });
  assert.equal(fail1.statusCode, HTTP_STATUS.UNAUTHORIZED);
  const fail2 = await request(app).post('/auth-check').send({ ok: false });
  assert.equal(fail2.statusCode, HTTP_STATUS.UNAUTHORIZED);
  const blocked = await request(app).post('/auth-check').send({ ok: false });
  assert.equal(blocked.statusCode, 429);
});
