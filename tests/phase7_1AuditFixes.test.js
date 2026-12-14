import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { APPLICATION_STATUS } from '../src/constants/applicationStatus.js';
import { HTTP_STATUS } from '../src/constants/httpStatus.js';
import { INTERNSHIP_STATUS } from '../src/constants/internshipStatus.js';
import { ROLES } from '../src/constants/roles.js';
import { createApplicationController } from '../src/controllers/application.controller.js';
import { createAuthController } from '../src/controllers/auth.controller.js';
import { createInternshipController } from '../src/controllers/internship.controller.js';
import { createAuthenticateMiddleware } from '../src/middlewares/auth.middleware.js';
import { errorHandler } from '../src/middlewares/error.middleware.js';
import { createRequireApprovedOrganization } from '../src/middlewares/role.middleware.js';
import { sanitizeRequest } from '../src/middlewares/sanitize.middleware.js';
import { WORK_MODES } from '../src/models/Internship.js';
import { ORGANIZATION_STATUSES } from '../src/models/Organization.js';
import { STUDENT_APPROVAL_STATUS } from '../src/models/StudentProfile.js';
import { ACCOUNT_STATUSES, AUTH_PROVIDERS } from '../src/models/User.js';
import { createApplicationRouter } from '../src/routes/v1/application.routes.js';
import { createAuthRouter } from '../src/routes/v1/auth.routes.js';
import { createInternshipRouter } from '../src/routes/v1/internship.routes.js';
import { createApplicationService } from '../src/services/application.service.js';
import { createAuthService } from '../src/services/auth.service.js';
import { createInternshipService } from '../src/services/internship.service.js';
import { ACCESS_COOKIE_NAME } from '../src/utils/cookies.js';
import { hashPassword } from '../src/utils/password.js';
import { generateAccessToken } from '../src/utils/tokens.js';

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
  CORS_ORIGINS: 'http://localhost:3000',
});

let oidSeq = 100;
function nextId() {
  return (oidSeq++).toString(16).padStart(24, '0');
}

function matchesFilter(doc, filter = {}) {
  for (const [key, cond] of Object.entries(filter)) {
    const val = doc[key];
    if (cond && typeof cond === 'object' && !(cond instanceof Date) && !Array.isArray(cond)) {
      if ('$gt' in cond && !(new Date(val).getTime() > new Date(cond.$gt).getTime())) return false;
      if ('$in' in cond && !cond.$in.some((item) => String(item) === String(val))) return false;
      continue;
    }
    if (String(val) !== String(cond)) return false;
  }
  return true;
}

function createPhase71Store() {
  const users = [];
  const studentProfiles = [];
  const organizations = [];
  const internships = [];
  const applications = [];
  const savedInternships = [];

  function wrapDoc(collection, doc) {
    return {
      ...doc,
      async save() {
        const idx = collection.findIndex((x) => x._id === this._id);
        if (idx >= 0) Object.assign(collection[idx], this.toObject());
        return this;
      },
      toObject() {
        const c = { ...this };
        delete c.save;
        delete c.toObject;
        delete c.toJSON;
        return c;
      },
      toJSON() {
        return this.toObject();
      },
    };
  }

  function singleQuery(collection, found) {
    let doc = found ? wrapDoc(collection, found) : null;
    const q = {
      populate(field) {
        if (doc) {
          if (field === 'organization') {
            const o = organizations.find((x) => x._id === String(doc.organization));
            if (o) doc.organization = { ...o };
          } else if (field === 'student') {
            const u = users.find((x) => x._id === String(doc.student));
            if (u) doc.student = { _id: u._id, fullName: u.fullName, email: u.email };
          } else if (field === 'internship') {
            const i = internships.find((x) => x._id === String(doc.internship));
            if (i) doc.internship = { ...i };
          }
        }
        return q;
      },
      select() {
        return q;
      },
      then(res, rej) {
        return Promise.resolve(doc).then(res, rej);
      },
    };
    return q;
  }

  function listQuery(collection, filter) {
    let items = collection.filter((x) => matchesFilter(x, filter)).map((x) => wrapDoc(collection, x));
    let sortSpec = { createdAt: -1 };
    let skipN = 0;
    let limitN = items.length || 50;
    const q = {
      populate(field) {
        items = items.map((doc) => {
          if (field === 'organization') {
            const o = organizations.find((x) => x._id === String(doc.organization));
            if (o) doc.organization = { ...o };
          } else if (field === 'student') {
            const u = users.find((x) => x._id === String(doc.student));
            if (u) doc.student = { _id: u._id, fullName: u.fullName, email: u.email };
          } else if (field === 'internship') {
            const i = internships.find((x) => x._id === String(doc.internship));
            if (i) doc.internship = { ...i };
          }
          return doc;
        });
        return q;
      },
      sort(spec) {
        sortSpec = spec;
        return q;
      },
      skip(n) {
        skipN = n;
        return q;
      },
      limit(n) {
        limitN = n;
        return q;
      },
      then(res, rej) {
        const [[k, dir]] = Object.entries(sortSpec);
        const sorted = [...items].sort((a, b) => (new Date(a[k] || 0) - new Date(b[k] || 0)) * dir);
        return Promise.resolve(sorted.slice(skipN, skipN + limitN)).then(res, rej);
      },
    };
    return q;
  }

  const UserModel = {
    findOne(query) {
      const found = users.find((u) => (query.email ? u.email === query.email : false)) || null;
      return singleQuery(users, found);
    },
    findById(id) {
      return singleQuery(users, users.find((u) => u._id === String(id)) || null);
    },
    addSeedUser(data) {
      const rec = {
        _id: nextId(),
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
        ...data,
      };
      users.push(rec);
      return rec;
    },
  };

  const StudentProfileModel = {
    async findOne({ user }) {
      return studentProfiles.find((p) => p.user === String(user)) || null;
    },
    async find(filter) {
      return studentProfiles.filter((p) => matchesFilter(p, filter));
    },
    addSeedProfile(data) {
      const rec = {
        _id: nextId(),
        headline: 'CS Student',
        university: 'NIT',
        degree: 'B.Tech',
        graduationYear: 2027,
        skills: ['Node.js'],
        status: STUDENT_APPROVAL_STATUS.APPROVED,
        ...data,
      };
      studentProfiles.push(rec);
      return rec;
    },
  };

  const OrganizationModel = {
    async find(filter) {
      return organizations.filter((o) => matchesFilter(o, filter));
    },
    async findOne({ user }) {
      return organizations.find((o) => o.user === String(user)) || null;
    },
    async findById(id) {
      return organizations.find((o) => o._id === String(id)) || null;
    },
    addSeedOrg(data) {
      const rec = {
        _id: nextId(),
        status: ORGANIZATION_STATUSES.APPROVED,
        location: 'Remote',
        industry: 'Tech',
        orgType: 'Startup',
        ...data,
      };
      organizations.push(rec);
      return rec;
    },
  };

  const InternshipModel = {
    find(filter) {
      return listQuery(internships, filter);
    },
    async countDocuments(filter) {
      return internships.filter((i) => matchesFilter(i, filter)).length;
    },
    findById(id) {
      return singleQuery(internships, internships.find((i) => i._id === String(id)) || null);
    },
    addSeedInternship(data) {
      const now = new Date();
      const rec = {
        _id: nextId(),
        createdAt: now,
        updatedAt: now,
        ...data,
      };
      internships.push(rec);
      return rec;
    },
  };

  const ApplicationModel = {
    find(filter) {
      return listQuery(applications, filter);
    },
    findOne(filter) {
      return singleQuery(applications, applications.find((a) => matchesFilter(a, filter)) || null);
    },
    async countDocuments(filter) {
      return applications.filter((a) => matchesFilter(a, filter)).length;
    },
    findById(id) {
      return singleQuery(applications, applications.find((a) => a._id === String(id)) || null);
    },
    addSeedApplication(data) {
      const now = new Date();
      const rec = {
        _id: nextId(),
        status: APPLICATION_STATUS.APPLIED,
        statusUpdatedAt: null,
        statusUpdatedBy: null,
        createdAt: now,
        updatedAt: now,
        ...data,
      };
      applications.push(rec);
      return rec;
    },
  };

  const SavedInternshipModel = {
    find(filter) {
      return listQuery(savedInternships, filter);
    },
    addSeedSaved(data) {
      const rec = { _id: nextId(), createdAt: new Date(), ...data };
      savedInternships.push(rec);
      return rec;
    },
  };

  return {
    users,
    studentProfiles,
    organizations,
    internships,
    applications,
    savedInternships,
    UserModel,
    StudentProfileModel,
    OrganizationModel,
    InternshipModel,
    ApplicationModel,
    SavedInternshipModel,
  };
}

function cookieFor(user) {
  const token = generateAccessToken({ sub: user._id, role: user.role }, testEnv);
  return `${ACCESS_COOKIE_NAME}=${token}`;
}

test('Phase 7.1 Priority 1 & 2: public pagination with blocked org, expired detail 404, saved internship filtering, and application status student profile', async () => {
  const store = createPhase71Store();
  const authenticate = createAuthenticateMiddleware({
    findUserById: (id) => store.UserModel.findById(id),
    getEnvConfig: () => testEnv,
  });
  const requireApprovedOrganization = createRequireApprovedOrganization({
    findOrganizationByUser: (userId) => store.OrganizationModel.findOne({ user: userId }),
  });

  const internshipService = createInternshipService({
    InternshipModel: store.InternshipModel,
    SavedInternshipModel: store.SavedInternshipModel,
    OrganizationModel: store.OrganizationModel,
  });
  const internshipRouter = createInternshipRouter(createInternshipController(internshipService), {
    authenticate,
    requireApprovedOrganization,
  });

  const applicationService = createApplicationService({
    ApplicationModel: store.ApplicationModel,
    InternshipModel: store.InternshipModel,
    StudentProfileModel: store.StudentProfileModel,
    OrganizationModel: store.OrganizationModel,
  });
  const applicationRouter = createApplicationRouter(
    createApplicationController(applicationService),
    { authenticate, requireApprovedOrganization, rateLimiter: (_r, _s, n) => n() }
  );

  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use(sanitizeRequest);
  app.use('/api/v1/internships', internshipRouter);
  app.use('/api/v1/applications', applicationRouter);
  app.use(errorHandler);

  const future = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  const past = new Date(Date.now() - 24 * 60 * 60 * 1000);

  const orgUser1 = store.UserModel.addSeedUser({ fullName: 'Org 1', email: 'o1@ex.com', role: ROLES.ORGANIZATION });
  const approvedOrg = store.OrganizationModel.addSeedOrg({
    user: orgUser1._id,
    organizationName: 'Approved Org',
    slug: 'approved-org',
    status: ORGANIZATION_STATUSES.APPROVED,
  });

  const orgUser2 = store.UserModel.addSeedUser({ fullName: 'Org 2', email: 'o2@ex.com', role: ROLES.ORGANIZATION });
  const blockedOrg = store.OrganizationModel.addSeedOrg({
    user: orgUser2._id,
    organizationName: 'Blocked Org',
    slug: 'blocked-org',
    status: ORGANIZATION_STATUSES.BLOCKED,
  });

  const activeInt1 = store.InternshipModel.addSeedInternship({
    organization: approvedOrg._id,
    createdBy: orgUser1._id,
    title: 'Active Intern 1',
    slug: 'active-1',
    description: 'Active 1',
    category: 'Eng',
    workMode: WORK_MODES.REMOTE,
    durationMonths: 3,
    applicationDeadline: future,
    status: INTERNSHIP_STATUS.PUBLISHED,
  });
  const activeInt2 = store.InternshipModel.addSeedInternship({
    organization: approvedOrg._id,
    createdBy: orgUser1._id,
    title: 'Active Intern 2',
    slug: 'active-2',
    description: 'Active 2',
    category: 'Eng',
    workMode: WORK_MODES.REMOTE,
    durationMonths: 3,
    applicationDeadline: future,
    status: INTERNSHIP_STATUS.PUBLISHED,
  });
  const blockedOrgInt = store.InternshipModel.addSeedInternship({
    organization: blockedOrg._id,
    createdBy: orgUser2._id,
    title: 'Blocked Org Intern',
    slug: 'blocked-org-int',
    description: 'Should not appear',
    category: 'Eng',
    workMode: WORK_MODES.REMOTE,
    durationMonths: 3,
    applicationDeadline: future,
    status: INTERNSHIP_STATUS.PUBLISHED,
  });
  const expiredInt = store.InternshipModel.addSeedInternship({
    organization: approvedOrg._id,
    createdBy: orgUser1._id,
    title: 'Expired Intern',
    slug: 'expired-int',
    description: 'Expired',
    category: 'Eng',
    workMode: WORK_MODES.REMOTE,
    durationMonths: 3,
    applicationDeadline: past,
    status: INTERNSHIP_STATUS.PUBLISHED,
  });
  const closedInt = store.InternshipModel.addSeedInternship({
    organization: approvedOrg._id,
    createdBy: orgUser1._id,
    title: 'Closed Intern',
    slug: 'closed-int',
    description: 'Closed',
    category: 'Eng',
    workMode: WORK_MODES.REMOTE,
    durationMonths: 3,
    applicationDeadline: future,
    status: INTERNSHIP_STATUS.CLOSED,
  });

  // 1. Pagination accuracy when an org is blocked
  const page1Res = await request(app).get('/api/v1/internships').query({ page: 1, limit: 1 });
  assert.equal(page1Res.statusCode, HTTP_STATUS.OK);
  assert.equal(page1Res.body.data.internships.length, 1);
  assert.equal(page1Res.body.data.pagination.total, 2);
  assert.equal(page1Res.body.data.pagination.totalPages, 2);

  // 2. Expired internship direct detail returns 404
  const expiredDetailRes = await request(app).get(`/api/v1/internships/${expiredInt._id}`);
  assert.equal(expiredDetailRes.statusCode, HTTP_STATUS.NOT_FOUND);

  // 3. Editing a closed internship is rejected
  const editClosedRes = await request(app)
    .put(`/api/v1/internships/organization/my/${closedInt._id}`)
    .set('Cookie', cookieFor(orgUser1))
    .send({ title: 'Should Fail' });
  assert.equal(editClosedRes.statusCode, HTTP_STATUS.BAD_REQUEST);

  // 4. Saved internships excludes closed, expired, and blocked-org internships
  const student = store.UserModel.addSeedUser({ fullName: 'Stu', email: 'stu@ex.com', role: ROLES.STUDENT });
  store.StudentProfileModel.addSeedProfile({ user: student._id, university: 'IIT Bombay' });

  store.SavedInternshipModel.addSeedSaved({ student: student._id, internship: activeInt1._id });
  store.SavedInternshipModel.addSeedSaved({ student: student._id, internship: closedInt._id });
  store.SavedInternshipModel.addSeedSaved({ student: student._id, internship: expiredInt._id });
  store.SavedInternshipModel.addSeedSaved({ student: student._id, internship: blockedOrgInt._id });

  const savedRes = await request(app)
    .get('/api/v1/internships/saved/my')
    .set('Cookie', cookieFor(student));
  assert.equal(savedRes.statusCode, HTTP_STATUS.OK);
  assert.equal(savedRes.body.data.savedInternships.length, 1);
  assert.equal(savedRes.body.data.pagination.total, 1);
  assert.equal(savedRes.body.data.savedInternships[0].internship.id, activeInt1._id);

  // 5. Unapproved student cannot apply
  const unapprovedStu = store.UserModel.addSeedUser({
    fullName: 'Pending Stu',
    email: 'pstu@ex.com',
    role: ROLES.STUDENT,
  });
  store.StudentProfileModel.addSeedProfile({
    user: unapprovedStu._id,
    status: STUDENT_APPROVAL_STATUS.PENDING,
  });
  const unapprovedApplyRes = await request(app)
    .post('/api/v1/applications')
    .set('Cookie', cookieFor(unapprovedStu))
    .send({ internshipId: activeInt2._id, resumeUrl: 'https://cdn.ex.com/cv.pdf' });
  assert.equal(unapprovedApplyRes.statusCode, HTTP_STATUS.FORBIDDEN);

  // 6. Application status update response includes student.profile consistently
  const seededApp = store.ApplicationModel.addSeedApplication({
    internship: activeInt1._id,
    student: student._id,
    organization: approvedOrg._id,
    resumeUrl: 'https://cdn.ex.com/stu.pdf',
  });
  const statusUpdateRes = await request(app)
    .patch(`/api/v1/applications/organization/${seededApp._id}/status`)
    .set('Cookie', cookieFor(orgUser1))
    .send({ status: APPLICATION_STATUS.SHORTLISTED });
  assert.equal(statusUpdateRes.statusCode, HTTP_STATUS.OK);
  assert.equal(statusUpdateRes.body.data.application.student.email, 'stu@ex.com');
  assert.equal(statusUpdateRes.body.data.application.student.profile.university, 'IIT Bombay');
});

test('Phase 7.1 Priority 2: forgotPassword anti-enumeration and resetPassword { email, otp, newPassword } compatibility', async () => {
  const store = createPhase71Store();
  const sentEmails = [];
  const user = store.UserModel.addSeedUser({
    fullName: 'Reset User',
    email: 'reset.compat@example.com',
    passwordHash: await hashPassword('OldPass123'),
    role: ROLES.STUDENT,
  });

  const authService = createAuthService({
    UserModel: store.UserModel,
    StudentProfileModel: store.StudentProfileModel,
    OrganizationModel: store.OrganizationModel,
    emailService: {
      async sendPasswordResetOtpEmail(payload) {
        sentEmails.push(payload);
        return { sent: true };
      },
    },
    getEnvConfig: () => testEnv,
  });

  const authRouter = createAuthRouter(
    createAuthController(authService, { getEnvConfig: () => testEnv }),
    { rateLimiter: (_r, _s, n) => n() }
  );

  const app = express();
  app.use(express.json());
  app.use('/api/v1/auth', authRouter);
  app.use(errorHandler);

  const validRes = await request(app)
    .post('/api/v1/auth/forgot-password')
    .send({ email: 'reset.compat@example.com' });
  const cooldownRes = await request(app)
    .post('/api/v1/auth/forgot-password')
    .send({ email: 'reset.compat@example.com' });
  const unknownRes = await request(app)
    .post('/api/v1/auth/forgot-password')
    .send({ email: 'doesnotexist@example.com' });

  // All three return identical 200 status and message; only 1 email sent
  assert.equal(validRes.statusCode, HTTP_STATUS.OK);
  assert.equal(cooldownRes.statusCode, HTTP_STATUS.OK);
  assert.equal(unknownRes.statusCode, HTTP_STATUS.OK);
  assert.equal(cooldownRes.body.message, unknownRes.body.message);
  assert.equal(sentEmails.length, 1);

  // Direct { email, otp, newPassword } contract works in both validator and service
  const resetRes = await request(app)
    .post('/api/v1/auth/reset-password')
    .send({
      email: 'reset.compat@example.com',
      otp: sentEmails[0].otp,
      newPassword: 'NewStrongPass456',
    });
  assert.equal(resetRes.statusCode, HTTP_STATUS.OK);
  assert.equal(user.resetPasswordOtpHash, null);
});

test('Phase 7.1 Smoke Test: createApp() mounts /api/v1 routes and enforces auth/404 handlers', async () => {
  const app = createApp(testEnv);

  const healthRes = await request(app).get('/api/v1/health');
  assert.ok([HTTP_STATUS.OK, HTTP_STATUS.SERVICE_UNAVAILABLE].includes(healthRes.statusCode));

  const unauthProfile = await request(app).get('/api/v1/student/profile');
  assert.equal(unauthProfile.statusCode, HTTP_STATUS.UNAUTHORIZED);

  const unauthOrgProfile = await request(app).get('/api/v1/organization/profile');
  assert.equal(unauthOrgProfile.statusCode, HTTP_STATUS.UNAUTHORIZED);

  const unauthApply = await request(app).post('/api/v1/applications').send({});
  assert.equal(unauthApply.statusCode, HTTP_STATUS.UNAUTHORIZED);

  const notFound = await request(app).get('/api/v1/nonexistent-endpoint');
  assert.equal(notFound.statusCode, HTTP_STATUS.NOT_FOUND);
});

test('Task 1 TRUST_PROXY: validates TRUST_PROXY values and sets Express trust proxy safely', async () => {
  const { parseEnv } = await import('../src/config/env.js');
  const baseEnv = {
    MONGODB_URI: 'mongodb://localhost:27017/shadenza_test',
    ACCESS_TOKEN_SECRET: 'a'.repeat(32),
    REFRESH_TOKEN_SECRET: 'b'.repeat(32),
  };

  const devParsed = parseEnv({ ...baseEnv, NODE_ENV: 'development' });
  assert.equal(devParsed.TRUST_PROXY, false);

  const prodParsed = parseEnv({
    ...baseEnv,
    NODE_ENV: 'production',
    ADMIN_ALLOWED_EMAILS: 'princebana499@gmail.com,s4hadenza@gmail.com',
  });
  assert.equal(prodParsed.TRUST_PROXY, 1);

  const customHops = parseEnv({
    ...baseEnv,
    NODE_ENV: 'production',
    ADMIN_ALLOWED_EMAILS: 'princebana499@gmail.com,s4hadenza@gmail.com',
    TRUST_PROXY: '2',
  });
  assert.equal(customHops.TRUST_PROXY, 2);

  const presetParsed = parseEnv({ ...baseEnv, TRUST_PROXY: 'loopback' });
  assert.equal(presetParsed.TRUST_PROXY, 'loopback');

  assert.throws(() => parseEnv({ ...baseEnv, TRUST_PROXY: 'true' }), /TRUST_PROXY/);
  assert.throws(() => parseEnv({ ...baseEnv, TRUST_PROXY: 'invalid_value' }), /TRUST_PROXY/);

  const devApp = createApp(devParsed);
  assert.equal(devApp.get('trust proxy'), false);

  const prodApp = createApp(prodParsed);
  assert.equal(prodApp.get('trust proxy'), 1);

  const forwardedRes = await request(prodApp)
    .get('/api/v1/nonexistent-endpoint')
    .set('X-Forwarded-For', '203.0.113.10');
  assert.equal(forwardedRes.statusCode, HTTP_STATUS.NOT_FOUND);
});

test('Task 2 ADMIN_ALLOWED_EMAILS: validates allowlist format, preserves both admin Gmails, and enforces production requirement', async () => {
  const { parseEnv } = await import('../src/config/env.js');
  const baseEnv = {
    MONGODB_URI: 'mongodb://localhost:27017/shadenza_test',
    ACCESS_TOKEN_SECRET: 'a'.repeat(32),
    REFRESH_TOKEN_SECRET: 'b'.repeat(32),
  };

  const valid = parseEnv({
    ...baseEnv,
    NODE_ENV: 'production',
    ADMIN_ALLOWED_EMAILS: ' PrinceBana499@gmail.com , s4hadenza@gmail.com , s4hadenza@gmail.com ',
  });
  assert.equal(valid.ADMIN_ALLOWED_EMAILS, 'princebana499@gmail.com,s4hadenza@gmail.com');

  const devEmpty = parseEnv({ ...baseEnv, NODE_ENV: 'development', ADMIN_ALLOWED_EMAILS: '' });
  assert.equal(devEmpty.ADMIN_ALLOWED_EMAILS, '');

  assert.throws(
    () => parseEnv({ ...baseEnv, ADMIN_ALLOWED_EMAILS: 'not-an-email' }),
    /ADMIN_ALLOWED_EMAILS/
  );
  assert.throws(
    () => parseEnv({ ...baseEnv, NODE_ENV: 'production', ADMIN_ALLOWED_EMAILS: '' }),
    /ADMIN_ALLOWED_EMAILS/
  );
});

test('Task 3 Shutdown: createShutdownHandler closes HTTP server, disconnects DB once, and exits safely', async () => {
  const { createShutdownHandler } = await import('../src/server.js');
  const events = [];
  let exitCode = null;

  const mockServer = {
    close(cb) {
      events.push('server.close');
      cb();
    },
  };
  const mockDisconnect = async () => {
    events.push('db.disconnect');
  };
  const mockLogger = {
    info: (msg) => events.push(`info:${msg}`),
    error: (msg) => events.push(`error:${msg}`),
  };

  const shutdown = createShutdownHandler({
    server: mockServer,
    disconnect: mockDisconnect,
    log: mockLogger,
    exit: (code) => {
      exitCode = code;
    },
    timeoutMs: 5000,
  });

  await shutdown('SIGTERM', 0);
  await shutdown('SIGINT', 0);

  assert.equal(exitCode, 0);
  assert.equal(events.filter((e) => e === 'server.close').length, 1);
  assert.equal(events.filter((e) => e === 'db.disconnect').length, 1);

  let errorExitCode = null;
  const errorShutdown = createShutdownHandler({
    server: mockServer,
    disconnect: mockDisconnect,
    log: mockLogger,
    exit: (code) => {
      errorExitCode = code;
    },
    timeoutMs: 5000,
  });
  await errorShutdown('unhandledRejection', 1, new Error('Simulated async crash'));
  assert.equal(errorExitCode, 1);
  assert.ok(events.includes('error:Fatal error (unhandledRejection)'));
});
