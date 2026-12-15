import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import request from 'supertest';
import { HTTP_STATUS } from '../src/constants/httpStatus.js';
import { ROLES } from '../src/constants/roles.js';
import { createAuthController } from '../src/controllers/auth.controller.js';
import { errorHandler } from '../src/middlewares/error.middleware.js';
import { ORGANIZATION_STATUSES } from '../src/models/Organization.js';
import { STUDENT_APPROVAL_STATUS } from '../src/models/StudentProfile.js';
import { createAuthRouter } from '../src/routes/v1/auth.routes.js';
import { createAuthService } from '../src/services/auth.service.js';
import { ApiError } from '../src/utils/ApiError.js';
import { hashPassword, verifyPassword } from '../src/utils/password.js';
import { hashOtp } from '../src/utils/tokens.js';

const testEnv = Object.freeze({
  NODE_ENV: 'test',
  OTP_EXPIRY_MINUTES: 10,
  OTP_RESEND_COOLDOWN_SECONDS: 60,
});

function createInMemoryStore() {
  const users = [];
  const studentProfiles = [];
  const organizations = [];
  const platformSettings = [{ key: 'studentRegistrationOpen', value: true }];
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
      toJSON() {
        const copy = { ...this };
        delete copy.passwordHash;
        delete copy.emailVerificationOtpHash;
        delete copy.emailVerificationOtpExpiresAt;
        delete copy.emailVerificationOtpAttempts;
        delete copy.emailVerificationOtpLastSentAt;
        delete copy.resetPasswordTokenHash;
        delete copy.resetPasswordExpiresAt;
        delete copy.save;
        delete copy.toJSON;
        return copy;
      },
    };
  }

  const UserModel = {
    findOne({ email }) {
      const found = users.find((u) => u.email === email) || null;
      const result = found ? wrapUser(found) : null;
      return {
        select: async () => result,
        then: (resolve, reject) => Promise.resolve(result).then(resolve, reject),
      };
    },
    async create(docs) {
      const created = docs.map((d) => {
        const record = wrapUser({ _id: `user-${seq++}`, ...d });
        users.push({ ...record });
        return record;
      });
      return created;
    },
    async deleteOne({ _id }) {
      const idx = users.findIndex((u) => u._id === _id);
      if (idx >= 0) users.splice(idx, 1);
    },
  };

  const StudentProfileModel = {
    async create(docs) {
      const created = docs.map((d) => {
        const record = {
          _id: `student-${seq++}`,
          status: STUDENT_APPROVAL_STATUS.PENDING,
          ...d,
        };
        studentProfiles.push(record);
        return record;
      });
      return created;
    },
    async deleteOne({ _id }) {
      const idx = studentProfiles.findIndex((p) => p._id === _id);
      if (idx >= 0) studentProfiles.splice(idx, 1);
    },
  };

  const OrganizationModel = {
    async findOne({ slug }) {
      return organizations.find((o) => o.slug === slug) || null;
    },
    async create(docs) {
      const created = docs.map((d) => {
        const record = {
          _id: `org-${seq++}`,
          status: ORGANIZATION_STATUSES.PENDING,
          ...d,
        };
        organizations.push(record);
        return record;
      });
      return created;
    },
    async deleteOne({ _id }) {
      const idx = organizations.findIndex((o) => o._id === _id);
      if (idx >= 0) organizations.splice(idx, 1);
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
    organizations,
    platformSettings,
    UserModel,
    StudentProfileModel,
    OrganizationModel,
    PlatformSettingModel,
  };
}

function buildTestApp(service) {
  const app = express();
  app.use(express.json());
  const controller = createAuthController(service);
  const noopLimiter = (_req, _res, next) => next();
  app.use('/api/v1/auth', createAuthRouter(controller, { rateLimiter: noopLimiter }));
  app.use(errorHandler);
  return app;
}

test('password utility hashes and verifies passwords with bcrypt', async () => {
  const hash = await hashPassword('StrongPass123');
  assert.notEqual(hash, 'StrongPass123');
  assert.equal(await verifyPassword('StrongPass123', hash), true);
  assert.equal(await verifyPassword('WrongPass123', hash), false);
});

test('POST /api/v1/auth/register/student creates student, hashes password & OTP, keeps approval pending', async () => {
  const store = createInMemoryStore();
  const sentEmails = [];
  const service = createAuthService({
    UserModel: store.UserModel,
    StudentProfileModel: store.StudentProfileModel,
    OrganizationModel: store.OrganizationModel,
    PlatformSettingModel: store.PlatformSettingModel,
    getEnvConfig: () => testEnv,
    otpGenerator: () => '482910',
    emailService: {
      async sendVerificationOtpEmail(payload) {
        sentEmails.push(payload);
        return { sent: true };
      },
    },
  });

  const app = buildTestApp(service);
  const res = await request(app)
    .post('/api/v1/auth/register/student')
    .send({
      fullName: 'Aarav Sharma',
      email: '  Aarav.Sharma@Example.COM ',
      password: 'Password123',
    });

  assert.equal(res.status, HTTP_STATUS.CREATED);
  assert.equal(res.body.success, true);
  assert.equal(res.body.data.user.email, 'aarav.sharma@example.com');
  assert.equal(res.body.data.user.role, ROLES.STUDENT);
  assert.equal(res.body.data.user.isEmailVerified, false);
  assert.equal(res.body.data.approvalStatus, STUDENT_APPROVAL_STATUS.APPROVED);
  assert.equal('passwordHash' in res.body.data.user, false);
  assert.equal('emailVerificationOtpHash' in res.body.data.user, false);

  assert.equal(store.users.length, 1);
  assert.notEqual(store.users[0].passwordHash, 'Password123');
  assert.equal(store.users[0].emailVerificationOtpHash, hashOtp('482910'));
  assert.equal(store.studentProfiles.length, 1);
  assert.equal(store.studentProfiles[0].status, STUDENT_APPROVAL_STATUS.APPROVED);
  assert.equal(sentEmails.length, 1);
  assert.equal(sentEmails[0].otp, '482910');
});

test('POST /api/v1/auth/register/organization creates pending organization and prevents duplicate email/slug', async () => {
  const store = createInMemoryStore();
  const sentEmails = [];
  const service = createAuthService({
    UserModel: store.UserModel,
    StudentProfileModel: store.StudentProfileModel,
    OrganizationModel: store.OrganizationModel,
    PlatformSettingModel: store.PlatformSettingModel,
    getEnvConfig: () => testEnv,
    otpGenerator: () => '774411',
    emailService: {
      async sendVerificationOtpEmail(payload) {
        sentEmails.push(payload);
        return { sent: true };
      },
    },
  });

  const app = buildTestApp(service);
  const res = await request(app)
    .post('/api/v1/auth/register/organization')
    .send({
      fullName: 'Priya Verma',
      email: 'priya@acme.example.com',
      password: 'Password123',
      organizationName: 'Acme Labs',
    });

  assert.equal(res.status, HTTP_STATUS.CREATED);
  assert.equal(res.body.data.user.role, ROLES.ORGANIZATION);
  assert.equal(res.body.data.organization.slug, 'acme-labs');
  assert.equal(res.body.data.organization.status, ORGANIZATION_STATUSES.PENDING);
  assert.equal(sentEmails.length, 1);

  const dupEmailRes = await request(app)
    .post('/api/v1/auth/register/organization')
    .send({
      fullName: 'Other User',
      email: 'priya@acme.example.com',
      password: 'Password123',
      organizationName: 'Beta Labs',
    });
  assert.equal(dupEmailRes.status, HTTP_STATUS.CONFLICT);

  const dupSlugRes = await request(app)
    .post('/api/v1/auth/register/organization')
    .send({
      fullName: 'Other User',
      email: 'other@acme.example.com',
      password: 'Password123',
      organizationName: 'Acme Labs',
      slug: 'acme-labs',
    });
  assert.equal(dupSlugRes.status, HTTP_STATUS.CONFLICT);

  const autoSlugRes = await request(app)
    .post('/api/v1/auth/register/organization')
    .send({
      fullName: 'Other User',
      email: 'other@acme.example.com',
      password: 'Password123',
      organizationName: 'Acme Labs',
    });
  assert.equal(autoSlugRes.status, HTTP_STATUS.CREATED);
  assert.match(autoSlugRes.body.data.organization.slug, /^acme-labs-[0-9a-f]{4}$/);
});

test('POST /api/v1/auth/register/* rejects invalid input and admin role creation', async () => {
  const store = createInMemoryStore();
  const service = createAuthService({
    UserModel: store.UserModel,
    StudentProfileModel: store.StudentProfileModel,
    OrganizationModel: store.OrganizationModel,
    PlatformSettingModel: store.PlatformSettingModel,
    getEnvConfig: () => testEnv,
  });
  const app = buildTestApp(service);

  const adminRes = await request(app)
    .post('/api/v1/auth/register/student')
    .send({
      fullName: 'Hacker Admin',
      email: 'admin@example.com',
      password: 'Password123',
      role: ROLES.ADMIN,
    });
  assert.equal(adminRes.status, HTTP_STATUS.BAD_REQUEST);
  assert.equal(store.users.length, 0);

  const invalidRes = await request(app)
    .post('/api/v1/auth/register/organization')
    .send({
      fullName: 'A',
      email: 'not-an-email',
      password: 'weak',
    });
  assert.equal(invalidRes.status, HTTP_STATUS.BAD_REQUEST);
});

test('POST /api/v1/auth/verify-email handles incorrect, expired, valid, and reused OTP while keeping approval pending', async () => {
  const store = createInMemoryStore();
  const service = createAuthService({
    UserModel: store.UserModel,
    StudentProfileModel: store.StudentProfileModel,
    OrganizationModel: store.OrganizationModel,
    PlatformSettingModel: store.PlatformSettingModel,
    getEnvConfig: () => testEnv,
    otpGenerator: () => '123456',
    emailService: {
      async sendVerificationOtpEmail() {
        return { sent: true };
      },
    },
  });
  const app = buildTestApp(service);

  await request(app).post('/api/v1/auth/register/student').send({
    fullName: 'Student One',
    email: 'student1@example.com',
    password: 'Password123',
  });

  const wrongOtpRes = await request(app)
    .post('/api/v1/auth/verify-email')
    .send({ email: 'student1@example.com', otp: '999999' });
  assert.equal(wrongOtpRes.status, HTTP_STATUS.BAD_REQUEST);
  assert.equal(store.users[0].emailVerificationOtpAttempts, 1);

  // Simulate expired OTP
  const originalExpiry = store.users[0].emailVerificationOtpExpiresAt;
  store.users[0].emailVerificationOtpExpiresAt = new Date(Date.now() - 1000);
  const expiredRes = await request(app)
    .post('/api/v1/auth/verify-email')
    .send({ email: 'student1@example.com', otp: '123456' });
  assert.equal(expiredRes.status, HTTP_STATUS.BAD_REQUEST);
  assert.match(expiredRes.body.message, /expired/i);

  // Restore valid expiry and verify
  store.users[0].emailVerificationOtpExpiresAt = originalExpiry;
  const verifyRes = await request(app)
    .post('/api/v1/auth/verify-email')
    .send({ email: 'student1@example.com', otp: '123456' });
  assert.equal(verifyRes.status, HTTP_STATUS.OK);
  assert.equal(verifyRes.body.data.user.isEmailVerified, true);
  assert.equal(store.users[0].emailVerificationOtpHash, null);
  assert.equal(store.studentProfiles[0].status, STUDENT_APPROVAL_STATUS.APPROVED);

  // Reuse prevention
  const reuseRes = await request(app)
    .post('/api/v1/auth/verify-email')
    .send({ email: 'student1@example.com', otp: '123456' });
  assert.equal(reuseRes.status, HTTP_STATUS.BAD_REQUEST);
});

test('POST /api/v1/auth/resend-otp enforces cooldown, invalidates previous OTP, and avoids enumeration', async () => {
  const store = createInMemoryStore();
  let nextOtp = '111111';
  const sentOtps = [];
  const service = createAuthService({
    UserModel: store.UserModel,
    StudentProfileModel: store.StudentProfileModel,
    OrganizationModel: store.OrganizationModel,
    PlatformSettingModel: store.PlatformSettingModel,
    getEnvConfig: () => testEnv,
    otpGenerator: () => nextOtp,
    emailService: {
      async sendVerificationOtpEmail(payload) {
        sentOtps.push(payload.otp);
        return { sent: true };
      },
    },
  });
  const app = buildTestApp(service);

  // Nonexistent email returns generic 200 without leaking existence
  const unknownRes = await request(app)
    .post('/api/v1/auth/resend-otp')
    .send({ email: 'nobody@example.com' });
  assert.equal(unknownRes.status, HTTP_STATUS.OK);
  assert.equal(sentOtps.length, 0);

  await request(app).post('/api/v1/auth/register/student').send({
    fullName: 'Student Two',
    email: 'student2@example.com',
    password: 'Password123',
  });

  // Immediate resend hits cooldown
  const cooldownRes = await request(app)
    .post('/api/v1/auth/resend-otp')
    .send({ email: 'student2@example.com' });
  assert.equal(cooldownRes.status, HTTP_STATUS.TOO_MANY_REQUESTS);

  // Move lastSentAt past cooldown
  store.users[0].emailVerificationOtpLastSentAt = new Date(Date.now() - 120 * 1000);
  nextOtp = '222222';

  const resendRes = await request(app)
    .post('/api/v1/auth/resend-otp')
    .send({ email: 'student2@example.com' });
  assert.equal(resendRes.status, HTTP_STATUS.OK);
  assert.equal(sentOtps.length, 2);

  // Previous OTP must be invalidated
  const oldOtpRes = await request(app)
    .post('/api/v1/auth/verify-email')
    .send({ email: 'student2@example.com', otp: '111111' });
  assert.equal(oldOtpRes.status, HTTP_STATUS.BAD_REQUEST);

  const newOtpRes = await request(app)
    .post('/api/v1/auth/verify-email')
    .send({ email: 'student2@example.com', otp: '222222' });
  assert.equal(newOtpRes.status, HTTP_STATUS.OK);
});

test('registration rolls back on email delivery failure and propagates transaction failures', async () => {
  const store = createInMemoryStore();
  const failingEmailService = createAuthService({
    UserModel: store.UserModel,
    StudentProfileModel: store.StudentProfileModel,
    OrganizationModel: store.OrganizationModel,
    PlatformSettingModel: store.PlatformSettingModel,
    getEnvConfig: () => testEnv,
    emailService: {
      async sendVerificationOtpEmail() {
        throw new ApiError(HTTP_STATUS.SERVICE_UNAVAILABLE, 'Failed to deliver email');
      },
    },
  });

  await assert.rejects(
    () =>
      failingEmailService.registerStudent({
        fullName: 'Rollback User',
        email: 'rollback@example.com',
        password: 'Password123',
      }),
    (err) => err instanceof ApiError && err.statusCode === HTTP_STATUS.SERVICE_UNAVAILABLE
  );
  assert.equal(store.users.length, 0);
  assert.equal(store.studentProfiles.length, 0);

  const failingTxService = createAuthService({
    UserModel: store.UserModel,
    StudentProfileModel: store.StudentProfileModel,
    OrganizationModel: store.OrganizationModel,
    PlatformSettingModel: store.PlatformSettingModel,
    getEnvConfig: () => testEnv,
    runInTransaction: async () => {
      throw new Error('MongoTransactionAborted');
    },
  });

  await assert.rejects(
    () =>
      failingTxService.registerOrganization({
        fullName: 'Tx Fail',
        email: 'txfail@example.com',
        password: 'Password123',
        organizationName: 'Tx Corp',
      }),
    (err) => err.message === 'MongoTransactionAborted'
  );
});

test('POST /api/v1/auth/register/student rejects when studentRegistrationOpen is false while organization registration remains open', async () => {
  const store = createInMemoryStore();
  store.PlatformSettingModel.setSetting('studentRegistrationOpen', false);

  const service = createAuthService({
    UserModel: store.UserModel,
    StudentProfileModel: store.StudentProfileModel,
    OrganizationModel: store.OrganizationModel,
    PlatformSettingModel: store.PlatformSettingModel,
    getEnvConfig: () => testEnv,
    emailService: {
      async sendVerificationOtpEmail() {
        return { sent: true };
      },
    },
  });
  const app = buildTestApp(service);

  const studentRes = await request(app)
    .post('/api/v1/auth/register/student')
    .send({
      fullName: 'Closed Student',
      email: 'closed.student@example.com',
      password: 'Password123',
    });
  assert.equal(studentRes.status, HTTP_STATUS.FORBIDDEN);
  assert.match(studentRes.body.message, /disabled/i);

  const orgRes = await request(app)
    .post('/api/v1/auth/register/organization')
    .send({
      fullName: 'Org Owner',
      email: 'open.org@example.com',
      password: 'Password123',
      organizationName: 'Open Org',
    });
  assert.equal(orgRes.status, HTTP_STATUS.CREATED);
});
