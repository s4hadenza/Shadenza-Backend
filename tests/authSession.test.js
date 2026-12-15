import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { HTTP_STATUS } from '../src/constants/httpStatus.js';
import { ROLES } from '../src/constants/roles.js';
import { createAuthController } from '../src/controllers/auth.controller.js';
import { createAuthenticateMiddleware } from '../src/middlewares/auth.middleware.js';
import { errorHandler } from '../src/middlewares/error.middleware.js';
import { createRequireApprovedOrganization } from '../src/middlewares/role.middleware.js';
import { ORGANIZATION_STATUSES } from '../src/models/Organization.js';
import { STUDENT_APPROVAL_STATUS } from '../src/models/StudentProfile.js';
import { ACCOUNT_STATUSES, AUTH_PROVIDERS } from '../src/models/User.js';
import { createAuthRouter } from '../src/routes/v1/auth.routes.js';
import { createAuthService } from '../src/services/auth.service.js';
import { ACCESS_COOKIE_NAME, REFRESH_COOKIE_NAME } from '../src/utils/cookies.js';
import { hashPassword } from '../src/utils/password.js';
import { hashToken, verifyAccessToken, verifyRefreshToken } from '../src/utils/tokens.js';

const testEnv = Object.freeze({
  NODE_ENV: 'test',
  API_PREFIX: '/api/v1',
  ACCESS_TOKEN_SECRET: 'test_access_secret_key_that_is_at_least_32_characters_long',
  REFRESH_TOKEN_SECRET: 'test_refresh_secret_key_that_is_at_least_32_characters_long',
  ACCESS_TOKEN_EXPIRES_IN: '15m',
  REFRESH_TOKEN_EXPIRES_IN: '7d',
  OTP_EXPIRY_MINUTES: 10,
  OTP_RESEND_COOLDOWN_SECONDS: 60,
  COOKIE_SECURE: false,
  COOKIE_SAME_SITE: 'lax',
  COOKIE_DOMAIN: 'localhost',
});

function createInMemoryAuthStore() {
  const users = [];
  const studentProfiles = [];
  const organizations = [];
  let seq = 1;

  function wrapUser(doc) {
    return {
      ...doc,
      async save() {
        const idx = users.findIndex((u) => u._id === this._id);
        if (idx >= 0) {
          users[idx] = { ...this };
        }
        return this;
      },
      toObject() {
        const copy = { ...this };
        delete copy.save;
        delete copy.toObject;
        delete copy.toJSON;
        return copy;
      },
      toJSON() {
        const copy = this.toObject();
        delete copy.passwordHash;
        delete copy.emailVerificationOtpHash;
        delete copy.emailVerificationOtpExpiresAt;
        delete copy.emailVerificationOtpAttempts;
        delete copy.emailVerificationOtpLastSentAt;
        delete copy.resetPasswordTokenHash;
        delete copy.resetPasswordExpiresAt;
        delete copy.refreshTokenHash;
        return copy;
      },
    };
  }

  function makeQuery(found) {
    const wrapped = found ? wrapUser(found) : null;
    return {
      select: async () => wrapped,
      then: (resolve, reject) => Promise.resolve(wrapped).then(resolve, reject),
    };
  }

  const UserModel = {
    findOne({ email }) {
      return makeQuery(users.find((u) => u.email === email) || null);
    },
    findById(id) {
      return makeQuery(users.find((u) => u._id === String(id)) || null);
    },
    addSeedUser(data) {
      const record = {
        _id: `user-${seq++}`,
        authProvider: AUTH_PROVIDERS.LOCAL,
        isEmailVerified: true,
        accountStatus: ACCOUNT_STATUSES.ACTIVE,
        refreshTokenHash: null,
        lastLoginAt: null,
        ...data,
      };
      users.push(record);
      return record;
    },
    removeById(id) {
      const idx = users.findIndex((u) => u._id === id);
      if (idx >= 0) users.splice(idx, 1);
    },
  };

  const StudentProfileModel = {
    async findOne({ user }) {
      return studentProfiles.find((p) => p.user === String(user)) || null;
    },
    addSeedProfile(data) {
      const record = {
        _id: `student-${seq++}`,
        status: STUDENT_APPROVAL_STATUS.PENDING,
        ...data,
      };
      studentProfiles.push(record);
      return record;
    },
  };

  const OrganizationModel = {
    async findOne({ user }) {
      return organizations.find((o) => o.user === String(user)) || null;
    },
    addSeedOrg(data) {
      const record = {
        _id: `org-${seq++}`,
        status: ORGANIZATION_STATUSES.PENDING,
        ...data,
      };
      organizations.push(record);
      return record;
    },
  };

  return { users, studentProfiles, organizations, UserModel, StudentProfileModel, OrganizationModel };
}

function buildTestApp(store) {
  const service = createAuthService({
    UserModel: store.UserModel,
    StudentProfileModel: store.StudentProfileModel,
    OrganizationModel: store.OrganizationModel,
    getEnvConfig: () => testEnv,
  });

  const controller = createAuthController(service, {
    getEnvConfig: () => testEnv,
  });

  const authenticate = createAuthenticateMiddleware({
    verifyToken: verifyAccessToken,
    findUserById: (id) => store.UserModel.findById(id),
    getEnvConfig: () => testEnv,
  });

  const requireApprovedOrg = createRequireApprovedOrganization({
    findOrganizationByUser: (userId) => store.OrganizationModel.findOne({ user: userId }),
  });

  const noopRateLimiter = (_req, _res, next) => next();
  const router = createAuthRouter(controller, {
    rateLimiter: noopRateLimiter,
    authenticate,
  });

  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/v1/auth', router);
  app.get('/api/v1/org-only-protected', authenticate, requireApprovedOrg, (_req, res) => {
    res.status(HTTP_STATUS.OK).json({ success: true });
  });
  app.use(errorHandler);

  return { app, service };
}

function extractCookiesMap(setCookieHeaders = []) {
  const cookies = {};
  for (const header of setCookieHeaders) {
    const [nameValue] = header.split(';');
    const eqIndex = nameValue.indexOf('=');
    if (eqIndex > 0) {
      const name = nameValue.slice(0, eqIndex).trim();
      const value = nameValue.slice(eqIndex + 1).trim();
      cookies[name] = { value, raw: header };
    }
  }
  return cookies;
}

test('POST /api/v1/auth/login logs in approved student, sets HttpOnly cookies, and hashes refresh token', async () => {
  const store = createInMemoryAuthStore();
  const passwordHash = await hashPassword('StrongPass123!');
  const user = store.UserModel.addSeedUser({
    fullName: 'Aarav Sharma',
    email: 'aarav@example.com',
    passwordHash,
    role: ROLES.STUDENT,
    isEmailVerified: true,
    accountStatus: ACCOUNT_STATUSES.ACTIVE,
  });
  store.StudentProfileModel.addSeedProfile({
    user: user._id,
    status: STUDENT_APPROVAL_STATUS.APPROVED,
  });

  const { app } = buildTestApp(store);
  const res = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: '  AARAV@Example.COM ', password: 'StrongPass123!' });

  assert.equal(res.status, HTTP_STATUS.OK);
  assert.equal(res.body.success, true);
  assert.equal(res.body.data.user.email, 'aarav@example.com');
  assert.equal(res.body.data.approvalStatus, STUDENT_APPROVAL_STATUS.APPROVED);
  assert.equal('passwordHash' in res.body.data.user, false);
  assert.equal('refreshTokenHash' in res.body.data.user, false);
  assert.equal('tokens' in res.body.data, false);

  const cookies = extractCookiesMap(res.headers['set-cookie']);
  assert.ok(cookies[ACCESS_COOKIE_NAME]?.value);
  assert.ok(cookies[REFRESH_COOKIE_NAME]?.value);
  assert.match(cookies[ACCESS_COOKIE_NAME].raw, /HttpOnly/i);
  assert.match(cookies[REFRESH_COOKIE_NAME].raw, /HttpOnly/i);
  assert.match(cookies[REFRESH_COOKIE_NAME].raw, /Path=\/api\/v1\/auth/i);

  const decodedAccess = verifyAccessToken(cookies[ACCESS_COOKIE_NAME].value, testEnv);
  const decodedRefresh = verifyRefreshToken(cookies[REFRESH_COOKIE_NAME].value, testEnv);
  assert.equal(decodedAccess.sub, user._id);
  assert.equal(decodedRefresh.sub, user._id);

  assert.equal(
    store.users[0].refreshTokenHash,
    hashToken(cookies[REFRESH_COOKIE_NAME].value)
  );
  assert.ok(store.users[0].lastLoginAt instanceof Date);
});

test('POST /api/v1/auth/login rejects invalid credentials, role injection, unverified, blocked, and unapproved student', async () => {
  const store = createInMemoryAuthStore();
  const passwordHash = await hashPassword('StrongPass123!');

  const rejectedStudent = store.UserModel.addSeedUser({
    fullName: 'Rejected Student',
    email: 'rejected@example.com',
    passwordHash,
    role: ROLES.STUDENT,
    isEmailVerified: true,
  });
  store.StudentProfileModel.addSeedProfile({
    user: rejectedStudent._id,
    status: STUDENT_APPROVAL_STATUS.REJECTED,
  });

  const pendingStudent = store.UserModel.addSeedUser({
    fullName: 'Pending Student',
    email: 'pending@example.com',
    passwordHash,
    role: ROLES.STUDENT,
    isEmailVerified: true,
  });
  store.StudentProfileModel.addSeedProfile({
    user: pendingStudent._id,
    status: STUDENT_APPROVAL_STATUS.PENDING,
  });

  store.UserModel.addSeedUser({
    fullName: 'Unverified Student',
    email: 'unverified@example.com',
    passwordHash,
    role: ROLES.STUDENT,
    isEmailVerified: false,
  });

  store.UserModel.addSeedUser({
    fullName: 'Blocked User',
    email: 'blocked@example.com',
    passwordHash,
    role: ROLES.ADMIN,
    isEmailVerified: true,
    accountStatus: ACCOUNT_STATUSES.BLOCKED,
  });

  store.UserModel.addSeedUser({
    fullName: 'Google Only',
    email: 'google@example.com',
    passwordHash: null,
    authProvider: AUTH_PROVIDERS.GOOGLE,
    role: ROLES.STUDENT,
    isEmailVerified: true,
  });

  const { app } = buildTestApp(store);

  const missingAccount = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: 'notregistered@example.com', password: 'WrongPassword1!' });
  assert.equal(missingAccount.status, HTTP_STATUS.NOT_FOUND);
  assert.equal(
    missingAccount.body.message,
    'Account not found. Please register your account first.'
  );

  const wrongPw = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: 'pending@example.com', password: 'WrongPassword1!' });
  assert.equal(wrongPw.status, HTTP_STATUS.UNAUTHORIZED);
  assert.equal(wrongPw.body.message, 'Invalid email or password');

  const googlePw = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: 'google@example.com', password: 'SomePassword1!' });
  assert.equal(googlePw.status, HTTP_STATUS.UNAUTHORIZED);
  assert.equal(googlePw.body.message, 'Invalid email or password');

  const roleInject = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: 'pending@example.com', password: 'StrongPass123!', role: ROLES.ADMIN });
  assert.equal(roleInject.status, HTTP_STATUS.BAD_REQUEST);

  const unverified = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: 'unverified@example.com', password: 'StrongPass123!' });
  assert.equal(unverified.status, HTTP_STATUS.FORBIDDEN);

  const blocked = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: 'blocked@example.com', password: 'StrongPass123!' });
  assert.equal(blocked.status, HTTP_STATUS.FORBIDDEN);

  const rejected = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: 'rejected@example.com', password: 'StrongPass123!' });
  assert.equal(rejected.status, HTTP_STATUS.FORBIDDEN);

  const pending = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: 'pending@example.com', password: 'StrongPass123!' });
  assert.equal(pending.status, HTTP_STATUS.OK);
  assert.ok(pending.body.data.accessToken);
});

test('Organization login allows pending status but blocks blocked orgs; protected org action requires approved org', async () => {
  const store = createInMemoryAuthStore();
  const passwordHash = await hashPassword('StrongPass123!');

  const pendingOrgUser = store.UserModel.addSeedUser({
    fullName: 'Org Owner',
    email: 'org@example.com',
    passwordHash,
    role: ROLES.ORGANIZATION,
    isEmailVerified: true,
  });
  const orgRecord = store.OrganizationModel.addSeedOrg({
    user: pendingOrgUser._id,
    organizationName: 'Acme Labs',
    slug: 'acme-labs',
    status: ORGANIZATION_STATUSES.PENDING,
  });

  const { app } = buildTestApp(store);

  const loginRes = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: 'org@example.com', password: 'StrongPass123!' });

  assert.equal(loginRes.status, HTTP_STATUS.OK);
  assert.equal(loginRes.body.data.organizationStatus, ORGANIZATION_STATUSES.PENDING);

  const cookies = extractCookiesMap(loginRes.headers['set-cookie']);
  const accessCookieHeader = `${ACCESS_COOKIE_NAME}=${cookies[ACCESS_COOKIE_NAME].value}`;

  const protectedWhilePending = await request(app)
    .get('/api/v1/org-only-protected')
    .set('Cookie', [accessCookieHeader]);
  assert.equal(protectedWhilePending.status, HTTP_STATUS.FORBIDDEN);

  orgRecord.status = ORGANIZATION_STATUSES.APPROVED;
  const protectedAfterApprove = await request(app)
    .get('/api/v1/org-only-protected')
    .set('Cookie', [accessCookieHeader]);
  assert.equal(protectedAfterApprove.status, HTTP_STATUS.OK);

  orgRecord.status = ORGANIZATION_STATUSES.BLOCKED;
  const blockedOrgLogin = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: 'org@example.com', password: 'StrongPass123!' });
  assert.equal(blockedOrgLogin.status, HTTP_STATUS.FORBIDDEN);
});

test('POST /api/v1/auth/refresh rotates tokens and prevents replay attacks', async () => {
  const store = createInMemoryAuthStore();
  const passwordHash = await hashPassword('StrongPass123!');
  store.UserModel.addSeedUser({
    fullName: 'Admin User',
    email: 'admin@example.com',
    passwordHash,
    role: ROLES.ADMIN,
    isEmailVerified: true,
  });

  const { app } = buildTestApp(store);

  const loginRes = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: 'admin@example.com', password: 'StrongPass123!' });
  assert.equal(loginRes.status, HTTP_STATUS.OK);

  const initialCookies = extractCookiesMap(loginRes.headers['set-cookie']);
  const firstRefreshToken = initialCookies[REFRESH_COOKIE_NAME].value;

  const refreshRes = await request(app)
    .post('/api/v1/auth/refresh')
    .set('Cookie', [`${REFRESH_COOKIE_NAME}=${firstRefreshToken}`]);
  assert.equal(refreshRes.status, HTTP_STATUS.OK);

  const rotatedCookies = extractCookiesMap(refreshRes.headers['set-cookie']);
  const secondRefreshToken = rotatedCookies[REFRESH_COOKIE_NAME].value;
  assert.notEqual(secondRefreshToken, firstRefreshToken);
  assert.equal(store.users[0].refreshTokenHash, hashToken(secondRefreshToken));

  // Replay attempt with the old refresh token must fail and revoke the active session.
  const replayRes = await request(app)
    .post('/api/v1/auth/refresh')
    .set('Cookie', [`${REFRESH_COOKIE_NAME}=${firstRefreshToken}`]);
  assert.equal(replayRes.status, HTTP_STATUS.UNAUTHORIZED);
  assert.equal(store.users[0].refreshTokenHash, null);

  // Even the newer token is now invalidated because replay revoked the session.
  const postReplayRes = await request(app)
    .post('/api/v1/auth/refresh')
    .set('Cookie', [`${REFRESH_COOKIE_NAME}=${secondRefreshToken}`]);
  assert.equal(postReplayRes.status, HTTP_STATUS.UNAUTHORIZED);

  // Unknown body fields are still rejected cleanly.
  const unknownFieldRes = await request(app)
    .post('/api/v1/auth/refresh')
    .send({ unexpectedField: 'bad-payload' });
  assert.equal(unknownFieldRes.status, HTTP_STATUS.BAD_REQUEST);

  // Body refresh token fallback rotates tokens cleanly when cookies are absent (e.g. mobile Safari).
  const reloginRes = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: 'admin@example.com', password: 'StrongPass123!' });
  assert.equal(reloginRes.status, HTTP_STATUS.OK);
  assert.ok(reloginRes.body.data.refreshToken);

  const bodyRefreshRes = await request(app)
    .post('/api/v1/auth/refresh')
    .send({ refreshToken: reloginRes.body.data.refreshToken });
  assert.equal(bodyRefreshRes.status, HTTP_STATUS.OK);
  assert.ok(bodyRefreshRes.body.data.accessToken);
  assert.ok(bodyRefreshRes.body.data.refreshToken);
  assert.notEqual(bodyRefreshRes.body.data.refreshToken, reloginRes.body.data.refreshToken);

  // Expired refresh token is rejected.
  const expiredRefresh = jwt.sign(
    { sub: store.users[0]._id, role: ROLES.ADMIN, tokenType: 'refresh' },
    testEnv.REFRESH_TOKEN_SECRET,
    { expiresIn: -10, issuer: 'shadenza-api' }
  );
  const expiredRes = await request(app)
    .post('/api/v1/auth/refresh')
    .set('Cookie', [`${REFRESH_COOKIE_NAME}=${expiredRefresh}`]);
  assert.equal(expiredRes.status, HTTP_STATUS.UNAUTHORIZED);
});

test('POST /api/v1/auth/logout invalidates refresh session, clears cookies, and is idempotent', async () => {
  const store = createInMemoryAuthStore();
  const passwordHash = await hashPassword('StrongPass123!');
  store.UserModel.addSeedUser({
    fullName: 'Admin User',
    email: 'admin@example.com',
    passwordHash,
    role: ROLES.ADMIN,
    isEmailVerified: true,
  });

  const { app } = buildTestApp(store);

  const loginRes = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: 'admin@example.com', password: 'StrongPass123!' });
  const cookies = extractCookiesMap(loginRes.headers['set-cookie']);
  const refreshToken = cookies[REFRESH_COOKIE_NAME].value;

  const logoutRes = await request(app)
    .post('/api/v1/auth/logout')
    .set('Cookie', [`${REFRESH_COOKIE_NAME}=${refreshToken}`]);
  assert.equal(logoutRes.status, HTTP_STATUS.OK);
  assert.equal(logoutRes.body.success, true);
  assert.equal(store.users[0].refreshTokenHash, null);

  const clearedCookies = extractCookiesMap(logoutRes.headers['set-cookie']);
  assert.equal(clearedCookies[ACCESS_COOKIE_NAME].value, '');
  assert.equal(clearedCookies[REFRESH_COOKIE_NAME].value, '');

  // Calling logout again without cookies still succeeds gracefully.
  const secondLogout = await request(app).post('/api/v1/auth/logout');
  assert.equal(secondLogout.status, HTTP_STATUS.OK);
  assert.equal(secondLogout.body.success, true);
});

test('GET /api/v1/auth/me returns sanitized current user when authenticated and rejects unauthenticated', async () => {
  const store = createInMemoryAuthStore();
  const passwordHash = await hashPassword('StrongPass123!');
  const student = store.UserModel.addSeedUser({
    fullName: 'Meera Nair',
    email: 'meera@example.com',
    passwordHash,
    role: ROLES.STUDENT,
    isEmailVerified: true,
  });
  store.StudentProfileModel.addSeedProfile({
    user: student._id,
    status: STUDENT_APPROVAL_STATUS.APPROVED,
  });

  const { app } = buildTestApp(store);

  const unauthRes = await request(app).get('/api/v1/auth/me');
  assert.equal(unauthRes.status, HTTP_STATUS.UNAUTHORIZED);

  const loginRes = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: 'meera@example.com', password: 'StrongPass123!' });
  const cookies = extractCookiesMap(loginRes.headers['set-cookie']);

  const meRes = await request(app)
    .get('/api/v1/auth/me')
    .set('Cookie', [`${ACCESS_COOKIE_NAME}=${cookies[ACCESS_COOKIE_NAME].value}`]);

  assert.equal(meRes.status, HTTP_STATUS.OK);
  assert.equal(meRes.body.data.user.email, 'meera@example.com');
  assert.equal(meRes.body.data.approvalStatus, STUDENT_APPROVAL_STATUS.APPROVED);
  assert.equal('passwordHash' in meRes.body.data.user, false);
  assert.equal('refreshTokenHash' in meRes.body.data.user, false);
});

test('POST /api/v1/auth/change-password updates password, rejects wrong current password, and rotates session', async () => {
  const store = createInMemoryAuthStore();
  const passwordHash = await hashPassword('StrongPass123!');
  store.UserModel.addSeedUser({
    fullName: 'Admin User',
    email: 'admin.change@example.com',
    passwordHash,
    role: ROLES.ADMIN,
    isEmailVerified: true,
  });

  const { app } = buildTestApp(store);

  const unauthRes = await request(app)
    .post('/api/v1/auth/change-password')
    .send({ currentPassword: 'StrongPass123!', newPassword: 'NewStrongPass123!' });
  assert.equal(unauthRes.status, HTTP_STATUS.UNAUTHORIZED);

  const loginRes = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: 'admin.change@example.com', password: 'StrongPass123!' });
  assert.equal(loginRes.status, HTTP_STATUS.OK);
  const cookies = extractCookiesMap(loginRes.headers['set-cookie']);
  const accessCookie = `${ACCESS_COOKIE_NAME}=${cookies[ACCESS_COOKIE_NAME].value}`;

  const wrongCurrentRes = await request(app)
    .post('/api/v1/auth/change-password')
    .set('Cookie', [accessCookie])
    .send({ currentPassword: 'WrongPass123!', newPassword: 'NewStrongPass123!' });
  assert.equal(wrongCurrentRes.status, HTTP_STATUS.UNAUTHORIZED);

  const changeRes = await request(app)
    .post('/api/v1/auth/change-password')
    .set('Cookie', [accessCookie])
    .send({ currentPassword: 'StrongPass123!', newPassword: 'NewStrongPass123!' });
  assert.equal(changeRes.status, HTTP_STATUS.OK);

  const oldLoginRes = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: 'admin.change@example.com', password: 'StrongPass123!' });
  assert.equal(oldLoginRes.status, HTTP_STATUS.UNAUTHORIZED);

  const newLoginRes = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: 'admin.change@example.com', password: 'NewStrongPass123!' });
  assert.equal(newLoginRes.status, HTTP_STATUS.OK);
});
