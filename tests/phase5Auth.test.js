import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { createGoogleTokenVerifier } from '../src/config/google.js';
import { HTTP_STATUS } from '../src/constants/httpStatus.js';
import { ROLES } from '../src/constants/roles.js';
import { createAuthController } from '../src/controllers/auth.controller.js';
import { errorHandler } from '../src/middlewares/error.middleware.js';
import { STUDENT_APPROVAL_STATUS } from '../src/models/StudentProfile.js';
import { ACCOUNT_STATUSES, AUTH_PROVIDERS } from '../src/models/User.js';
import { createAuthRouter } from '../src/routes/v1/auth.routes.js';
import { createAuthService } from '../src/services/auth.service.js';
import { ACCESS_COOKIE_NAME, REFRESH_COOKIE_NAME } from '../src/utils/cookies.js';
import { hashPassword } from '../src/utils/password.js';
import { hashToken } from '../src/utils/tokens.js';

const TEST_GOOGLE_CLIENT_ID = 'test-google-client-id.apps.googleusercontent.com';

const testEnv = Object.freeze({
  NODE_ENV: 'test',
  API_PREFIX: '/api/v1',
  ACCESS_TOKEN_SECRET: 'test_access_secret_key_that_is_at_least_32_characters_long',
  REFRESH_TOKEN_SECRET: 'test_refresh_secret_key_that_is_at_least_32_characters_long',
  ACCESS_TOKEN_EXPIRES_IN: '15m',
  REFRESH_TOKEN_EXPIRES_IN: '7d',
  OTP_EXPIRY_MINUTES: 10,
  OTP_RESEND_COOLDOWN_SECONDS: 60,
  RESET_TOKEN_EXPIRY_MINUTES: 15,
  GOOGLE_CLIENT_ID: TEST_GOOGLE_CLIENT_ID,
  COOKIE_SECURE: false,
  COOKIE_SAME_SITE: 'lax',
  COOKIE_DOMAIN: 'localhost',
});

function createInMemoryPhase5Store() {
  const users = [];
  const studentProfiles = [];
  const organizations = [];
  const platformSettings = [];
  let seq = 1;

  function wrapUser(doc) {
    return {
      ...doc,
      async save() {
        const idx = users.findIndex((u) => u._id === this._id);
        if (idx >= 0) {
          Object.assign(users[idx], this.toObject());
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
        delete copy.resetPasswordOtpHash;
        delete copy.resetPasswordOtpExpiresAt;
        delete copy.resetPasswordOtpAttempts;
        delete copy.resetPasswordOtpLastSentAt;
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
    findOne(query) {
      let found = null;
      if (query.email) {
        found = users.find((u) => u.email === query.email) || null;
      } else if (query.googleId) {
        found = users.find((u) => u.googleId === query.googleId) || null;
      } else if (query.resetPasswordTokenHash) {
        found =
          users.find((u) => u.resetPasswordTokenHash === query.resetPasswordTokenHash) || null;
      }
      return makeQuery(found);
    },
    findById(id) {
      return makeQuery(users.find((u) => u._id === String(id)) || null);
    },
    async create(docs) {
      return docs.map((d) => {
        const record = {
          _id: `user-${seq++}`,
          authProvider: AUTH_PROVIDERS.LOCAL,
          isEmailVerified: false,
          accountStatus: ACCOUNT_STATUSES.ACTIVE,
          passwordHash: null,
          resetPasswordOtpHash: null,
          resetPasswordOtpExpiresAt: null,
          resetPasswordOtpAttempts: 0,
          resetPasswordOtpLastSentAt: null,
          resetPasswordTokenHash: null,
          resetPasswordExpiresAt: null,
          refreshTokenHash: null,
          lastLoginAt: null,
          ...d,
        };
        users.push(record);
        return wrapUser(record);
      });
    },
    async deleteOne({ _id }) {
      const idx = users.findIndex((u) => u._id === _id);
      if (idx >= 0) users.splice(idx, 1);
    },
    addSeedUser(data) {
      const record = {
        _id: `user-${seq++}`,
        authProvider: AUTH_PROVIDERS.LOCAL,
        isEmailVerified: true,
        accountStatus: ACCOUNT_STATUSES.ACTIVE,
        resetPasswordOtpHash: null,
        resetPasswordOtpExpiresAt: null,
        resetPasswordOtpAttempts: 0,
        resetPasswordOtpLastSentAt: null,
        resetPasswordTokenHash: null,
        resetPasswordExpiresAt: null,
        refreshTokenHash: null,
        lastLoginAt: null,
        ...data,
      };
      users.push(record);
      return record;
    },
  };

  const StudentProfileModel = {
    async findOne({ user }) {
      return studentProfiles.find((p) => p.user === String(user)) || null;
    },
    async create(docs) {
      return docs.map((d) => {
        const record = {
          _id: `student-${seq++}`,
          status: STUDENT_APPROVAL_STATUS.PENDING,
          ...d,
        };
        studentProfiles.push(record);
        return record;
      });
    },
    async deleteOne({ _id }) {
      const idx = studentProfiles.findIndex((p) => p._id === _id);
      if (idx >= 0) studentProfiles.splice(idx, 1);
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
  };

  const PlatformSettingModel = {
    async findOne({ key }) {
      return platformSettings.find((s) => s.key === key) || null;
    },
    setSetting(key, value) {
      const existing = platformSettings.find((s) => s.key === key);
      if (existing) {
        existing.value = value;
      } else {
        platformSettings.push({ key, value });
      }
    },
  };

  return {
    users,
    studentProfiles,
    UserModel,
    StudentProfileModel,
    OrganizationModel,
    PlatformSettingModel,
  };
}

function buildPhase5App({ googleTokenMap = new Map() } = {}) {
  const store = createInMemoryPhase5Store();
  const sentResetOtps = [];

  const mockEmailService = {
    async sendVerificationOtpEmail() {
      return { sent: true };
    },
    async sendPasswordResetOtpEmail(payload) {
      sentResetOtps.push(payload);
      return { sent: true, messageId: 'mock-reset-otp-id' };
    },
  };

  const mockGoogleVerifier = createGoogleTokenVerifier({
    getEnvConfig: () => testEnv,
    clientFactory: () => ({
      async verifyIdToken({ idToken }) {
        const entry = googleTokenMap.get(idToken);
        if (!entry) {
          throw new Error('Invalid Google ID token');
        }
        return {
          getPayload: () => entry,
        };
      },
    }),
  });

  const authService = createAuthService({
    UserModel: store.UserModel,
    StudentProfileModel: store.StudentProfileModel,
    OrganizationModel: store.OrganizationModel,
    PlatformSettingModel: store.PlatformSettingModel,
    emailService: mockEmailService,
    googleTokenVerifier: mockGoogleVerifier,
    getEnvConfig: () => testEnv,
  });

  const authController = createAuthController(authService, {
    getEnvConfig: () => testEnv,
  });

  const noopRateLimiter = (_req, _res, next) => next();
  const authRouter = createAuthRouter(authController, { rateLimiter: noopRateLimiter });

  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/v1/auth', authRouter);
  app.use(errorHandler);

  return { app, store, sentResetOtps, googleTokenMap };
}

test('Phase 5 Forgot Password: valid email, unknown email, resend protection, OTP verification, expiry, replay, and full reset flow', async () => {
  const { app, store, sentResetOtps } = buildPhase5App();

  const oldPassword = 'OldPassword123';
  const newPassword = 'NewPassword456';
  const user = store.UserModel.addSeedUser({
    fullName: 'Reset Student',
    email: 'reset.student@example.com',
    passwordHash: await hashPassword(oldPassword),
    role: ROLES.STUDENT,
    refreshTokenHash: hashToken('existing-active-refresh-token'),
  });
  store.StudentProfileModel.addSeedProfile({
    user: user._id,
    status: STUDENT_APPROVAL_STATUS.APPROVED,
  });

  // 1. Forgot password with valid email
  const forgotRes = await request(app)
    .post('/api/v1/auth/forgot-password')
    .send({ email: 'reset.student@example.com' });

  assert.equal(forgotRes.statusCode, HTTP_STATUS.OK);
  assert.equal(forgotRes.body.success, true);
  assert.equal(sentResetOtps.length, 1);
  assert.match(sentResetOtps[0].otp, /^\d{6}$/);
  assert.equal(sentResetOtps[0].expiresInMinutes, 10);
  assert.notEqual(user.resetPasswordOtpHash, sentResetOtps[0].otp);
  assert.ok(user.resetPasswordOtpHash);

  // Resend protection (suppresses duplicate email without leaking account existence via 429)
  const resendRes = await request(app)
    .post('/api/v1/auth/forgot-password')
    .send({ email: 'reset.student@example.com' });
  assert.equal(resendRes.statusCode, HTTP_STATUS.OK);
  assert.equal(resendRes.body.message, forgotRes.body.message);
  assert.equal(sentResetOtps.length, 1);

  // 2. Forgot password with unknown email returns same generic 200 response
  const unknownRes = await request(app)
    .post('/api/v1/auth/forgot-password')
    .send({ email: 'unknown.person@example.com' });
  assert.equal(unknownRes.statusCode, HTTP_STATUS.OK);
  assert.equal(unknownRes.body.message, forgotRes.body.message);
  assert.equal(sentResetOtps.length, 1);

  // 4. Invalid OTP
  const invalidOtpRes = await request(app)
    .post('/api/v1/auth/verify-reset-otp')
    .send({ email: 'reset.student@example.com', otp: '000000' });
  assert.equal(invalidOtpRes.statusCode, HTTP_STATUS.BAD_REQUEST);

  // 3. OTP expiry
  const validOtp = sentResetOtps[0].otp;
  const savedExpiry = user.resetPasswordOtpExpiresAt;
  user.resetPasswordOtpExpiresAt = new Date(Date.now() - 60 * 1000);
  const expiredOtpRes = await request(app)
    .post('/api/v1/auth/verify-reset-otp')
    .send({ email: 'reset.student@example.com', otp: validOtp });
  assert.equal(expiredOtpRes.statusCode, HTTP_STATUS.BAD_REQUEST);
  assert.match(expiredOtpRes.body.message, /expired/i);

  // Restore valid expiry for step 6
  user.resetPasswordOtpExpiresAt = savedExpiry;

  // 6. Valid reset OTP issues single-use resetToken
  const verifyOtpRes = await request(app)
    .post('/api/v1/auth/verify-reset-otp')
    .send({ email: 'reset.student@example.com', otp: validOtp });
  assert.equal(verifyOtpRes.statusCode, HTTP_STATUS.OK);
  assert.ok(verifyOtpRes.body.data.resetToken);
  assert.equal(user.resetPasswordOtpHash, null);
  assert.ok(user.resetPasswordTokenHash);
  assert.notEqual(user.resetPasswordTokenHash, verifyOtpRes.body.data.resetToken);

  // 5. OTP replay prevention
  const replayOtpRes = await request(app)
    .post('/api/v1/auth/verify-reset-otp')
    .send({ email: 'reset.student@example.com', otp: validOtp });
  assert.equal(replayOtpRes.statusCode, HTTP_STATUS.BAD_REQUEST);

  // 7. Reset token expiry
  const resetToken = verifyOtpRes.body.data.resetToken;
  const savedTokenExpiry = user.resetPasswordExpiresAt;
  user.resetPasswordExpiresAt = new Date(Date.now() - 60 * 1000);
  const expiredTokenRes = await request(app)
    .post('/api/v1/auth/reset-password')
    .send({ resetToken, newPassword });
  assert.equal(expiredTokenRes.statusCode, HTTP_STATUS.BAD_REQUEST);
  assert.match(expiredTokenRes.body.message, /expired/i);

  // Issue a fresh OTP & reset token to complete 8, 9, 10
  user.resetPasswordOtpLastSentAt = new Date(Date.now() - 120 * 1000);
  await request(app)
    .post('/api/v1/auth/forgot-password')
    .send({ email: 'reset.student@example.com' });
  const secondOtp = sentResetOtps[1].otp;
  const secondVerifyRes = await request(app)
    .post('/api/v1/auth/verify-reset-otp')
    .send({ email: 'reset.student@example.com', otp: secondOtp });
  assert.equal(secondVerifyRes.statusCode, HTTP_STATUS.OK);
  const freshResetToken = secondVerifyRes.body.data.resetToken;
  assert.ok(savedTokenExpiry);

  // 8. Successful password reset clears fields and invalidates refresh session
  const resetRes = await request(app)
    .post('/api/v1/auth/reset-password')
    .send({ resetToken: freshResetToken, newPassword });
  assert.equal(resetRes.statusCode, HTTP_STATUS.OK);
  assert.equal(user.resetPasswordTokenHash, null);
  assert.equal(user.resetPasswordExpiresAt, null);
  assert.equal(user.resetPasswordOtpHash, null);
  assert.equal(user.refreshTokenHash, null);

  // 9. Reset token reuse prevention
  const reuseTokenRes = await request(app)
    .post('/api/v1/auth/reset-password')
    .send({ resetToken: freshResetToken, newPassword: 'AnotherPassword789' });
  assert.equal(reuseTokenRes.statusCode, HTTP_STATUS.BAD_REQUEST);

  // 10. Old password no longer works, new password works
  const oldLoginRes = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: 'reset.student@example.com', password: oldPassword });
  assert.equal(oldLoginRes.statusCode, HTTP_STATUS.UNAUTHORIZED);

  const newLoginRes = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: 'reset.student@example.com', password: newPassword });
  assert.equal(newLoginRes.statusCode, HTTP_STATUS.OK);
});

test('Phase 5 Google Login: token verification, audience, unverified email, linking, blocked user, student approval, and admin protection', async () => {
  const googleTokenMap = new Map();
  const { app, store } = buildPhase5App({ googleTokenMap });
  const futureExp = Math.floor(Date.now() / 1000) + 3600;

  // 11. Google token verification failure
  const badTokenRes = await request(app)
    .post('/api/v1/auth/google')
    .send({ idToken: 'invalid-google-token' });
  assert.equal(badTokenRes.statusCode, HTTP_STATUS.UNAUTHORIZED);

  // 12. Invalid Google audience
  googleTokenMap.set('wrong-aud-token', {
    sub: 'google-sub-wrong-aud',
    email: 'wrongaud@example.com',
    email_verified: true,
    aud: 'different-client-id.apps.googleusercontent.com',
    iss: 'https://accounts.google.com',
    exp: futureExp,
    name: 'Wrong Audience',
  });
  const wrongAudRes = await request(app)
    .post('/api/v1/auth/google')
    .send({ idToken: 'wrong-aud-token' });
  assert.equal(wrongAudRes.statusCode, HTTP_STATUS.UNAUTHORIZED);
  assert.match(wrongAudRes.body.message, /audience/i);

  // 13. Unverified Google email
  googleTokenMap.set('unverified-email-token', {
    sub: 'google-sub-unverified',
    email: 'unverified@example.com',
    email_verified: false,
    aud: TEST_GOOGLE_CLIENT_ID,
    iss: 'https://accounts.google.com',
    exp: futureExp,
    name: 'Unverified User',
  });
  const unverifiedRes = await request(app)
    .post('/api/v1/auth/google')
    .send({ idToken: 'unverified-email-token' });
  assert.equal(unverifiedRes.statusCode, HTTP_STATUS.UNAUTHORIZED);
  assert.match(unverifiedRes.body.message, /verified/i);

  // 14. Existing account linking (approved local student links Google identity & gets cookies)
  const localStudent = store.UserModel.addSeedUser({
    fullName: 'Local Approved Student',
    email: 'approved.student@example.com',
    passwordHash: await hashPassword('Password123'),
    role: ROLES.STUDENT,
    authProvider: AUTH_PROVIDERS.LOCAL,
    isEmailVerified: true,
  });
  store.StudentProfileModel.addSeedProfile({
    user: localStudent._id,
    status: STUDENT_APPROVAL_STATUS.APPROVED,
  });

  googleTokenMap.set('valid-linking-token', {
    sub: 'google-sub-linked-1',
    email: 'approved.student@example.com',
    email_verified: true,
    aud: TEST_GOOGLE_CLIENT_ID,
    iss: 'https://accounts.google.com',
    exp: futureExp,
    name: 'Local Approved Student',
  });

  const linkedRes = await request(app)
    .post('/api/v1/auth/google')
    .send({ idToken: 'valid-linking-token' });
  assert.equal(linkedRes.statusCode, HTTP_STATUS.OK);
  assert.equal(localStudent.googleId, 'google-sub-linked-1');
  assert.ok(localStudent.refreshTokenHash);
  const cookies = linkedRes.headers['set-cookie'] || [];
  assert.ok(cookies.some((c) => c.startsWith(`${ACCESS_COOKIE_NAME}=`)));
  assert.ok(cookies.some((c) => c.startsWith(`${REFRESH_COOKIE_NAME}=`)));

  // 15. Blocked user rejection
  const blockedUser = store.UserModel.addSeedUser({
    fullName: 'Blocked Student',
    email: 'blocked.student@example.com',
    role: ROLES.STUDENT,
    accountStatus: ACCOUNT_STATUSES.BLOCKED,
    isEmailVerified: true,
  });
  store.StudentProfileModel.addSeedProfile({
    user: blockedUser._id,
    status: STUDENT_APPROVAL_STATUS.APPROVED,
  });
  googleTokenMap.set('blocked-user-token', {
    sub: 'google-sub-blocked',
    email: 'blocked.student@example.com',
    email_verified: true,
    aud: TEST_GOOGLE_CLIENT_ID,
    iss: 'https://accounts.google.com',
    exp: futureExp,
    name: 'Blocked Student',
  });
  const blockedRes = await request(app)
    .post('/api/v1/auth/google')
    .send({ idToken: 'blocked-user-token' });
  assert.equal(blockedRes.statusCode, HTTP_STATUS.FORBIDDEN);
  assert.match(blockedRes.body.message, /blocked/i);

  // 16. New Google student is auto-approved and logged in immediately without admin wait
  googleTokenMap.set('new-google-student-token', {
    sub: 'google-sub-new-student',
    email: 'new.google.student@example.com',
    email_verified: true,
    aud: TEST_GOOGLE_CLIENT_ID,
    iss: 'https://accounts.google.com',
    exp: futureExp,
    name: 'New Google Student',
  });
  const newStudentRes = await request(app)
    .post('/api/v1/auth/google')
    .send({ idToken: 'new-google-student-token' });
  assert.equal(newStudentRes.statusCode, HTTP_STATUS.OK);
  assert.equal(newStudentRes.body.data.approvalStatus, STUDENT_APPROVAL_STATUS.APPROVED);
  assert.ok(newStudentRes.body.data.accessToken);
  assert.ok((newStudentRes.headers['set-cookie'] || []).length > 0);
  const createdStudent = store.users.find((u) => u.email === 'new.google.student@example.com');
  assert.ok(createdStudent);
  assert.equal(createdStudent.authProvider, AUTH_PROVIDERS.GOOGLE);
  assert.equal(createdStudent.googleId, 'google-sub-new-student');

  // 17. Admin account protection (role: 'admin' rejected & existing admin email cannot sign in via Google)
  const adminSignupRes = await request(app)
    .post('/api/v1/auth/google')
    .send({ idToken: 'new-google-student-token', role: ROLES.ADMIN });
  assert.equal(adminSignupRes.statusCode, HTTP_STATUS.BAD_REQUEST);

  store.UserModel.addSeedUser({
    fullName: 'Platform Admin',
    email: 'admin@shadenza.example.com',
    passwordHash: await hashPassword('AdminPass123'),
    role: ROLES.ADMIN,
    isEmailVerified: true,
  });
  googleTokenMap.set('admin-email-token', {
    sub: 'google-sub-admin-attempt',
    email: 'admin@shadenza.example.com',
    email_verified: true,
    aud: TEST_GOOGLE_CLIENT_ID,
    iss: 'https://accounts.google.com',
    exp: futureExp,
    name: 'Platform Admin',
  });
  const adminGoogleRes = await request(app)
    .post('/api/v1/auth/google')
    .send({ idToken: 'admin-email-token' });
  assert.equal(adminGoogleRes.statusCode, HTTP_STATUS.FORBIDDEN);
  assert.equal(adminGoogleRes.headers['set-cookie'], undefined);
});
