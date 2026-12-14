import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { APPLICATION_STATUS } from '../src/constants/applicationStatus.js';
import { HTTP_STATUS } from '../src/constants/httpStatus.js';
import { INTERNSHIP_STATUS } from '../src/constants/internshipStatus.js';
import { ROLES } from '../src/constants/roles.js';
import { createAdminController } from '../src/controllers/admin.controller.js';
import { createAuthenticateMiddleware } from '../src/middlewares/auth.middleware.js';
import { errorHandler } from '../src/middlewares/error.middleware.js';
import { createRequireAdmin } from '../src/middlewares/role.middleware.js';
import { ORGANIZATION_STATUSES } from '../src/models/Organization.js';
import { STUDENT_APPROVAL_STATUS } from '../src/models/StudentProfile.js';
import { ACCOUNT_STATUSES, AUTH_PROVIDERS } from '../src/models/User.js';
import { createAdminRouter } from '../src/routes/v1/admin.routes.js';
import { createAdminService } from '../src/services/admin.service.js';
import { ACCESS_COOKIE_NAME } from '../src/utils/cookies.js';
import { generateAccessToken } from '../src/utils/tokens.js';

const testEnv = Object.freeze({
  NODE_ENV: 'test',
  API_PREFIX: '/api/v1',
  ACCESS_TOKEN_SECRET: 'test_access_secret_key_that_is_at_least_32_characters_long',
  REFRESH_TOKEN_SECRET: 'test_refresh_secret_key_that_is_at_least_32_characters_long',
  ACCESS_TOKEN_EXPIRES_IN: '15m',
  REFRESH_TOKEN_EXPIRES_IN: '7d',
});

let seq = 1;
function nextId() {
  return (seq++).toString(16).padStart(24, '0');
}

function matchesFilter(doc, filter = {}) {
  for (const [key, cond] of Object.entries(filter)) {
    const val = doc[key];
    if (cond && typeof cond === 'object' && !(cond instanceof Date) && !Array.isArray(cond)) {
      if ('$gte' in cond && !(new Date(val).getTime() >= new Date(cond.$gte).getTime())) return false;
      if ('$in' in cond && !cond.$in.some((item) => String(item) === String(val))) return false;
      continue;
    }
    if (String(val) !== String(cond)) return false;
  }
  return true;
}

function createInMemoryAdminStore() {
  const users = [];
  const studentProfiles = [];
  const organizations = [];
  const internships = [];
  const applications = [];

  function wrapUser(doc) {
    return {
      ...doc,
      toObject() {
        const c = { ...this };
        delete c.toObject;
        delete c.toJSON;
        return c;
      },
      toJSON() {
        const c = this.toObject();
        delete c.passwordHash;
        delete c.refreshTokenHash;
        delete c.resetPasswordOtpHash;
        delete c.resetPasswordTokenHash;
        return c;
      },
    };
  }

  const UserModel = {
    findById(id) {
      const found = users.find((u) => u._id === String(id)) || null;
      const wrapped = found ? wrapUser(found) : null;
      return {
        select: async () => wrapped,
        then: (res, rej) => Promise.resolve(wrapped).then(res, rej),
      };
    },
    async countDocuments(filter) {
      return users.filter((u) => matchesFilter(u, filter)).length;
    },
    addSeedUser(data) {
      const rec = {
        _id: nextId(),
        authProvider: AUTH_PROVIDERS.LOCAL,
        isEmailVerified: true,
        accountStatus: ACCOUNT_STATUSES.ACTIVE,
        createdAt: new Date(),
        ...data,
      };
      users.push(rec);
      return rec;
    },
  };

  const StudentProfileModel = {
    async countDocuments(filter) {
      return studentProfiles.filter((p) => matchesFilter(p, filter)).length;
    },
    addSeedProfile(data) {
      const rec = { _id: nextId(), status: STUDENT_APPROVAL_STATUS.PENDING, ...data };
      studentProfiles.push(rec);
      return rec;
    },
  };

  const OrganizationModel = {
    async countDocuments(filter) {
      return organizations.filter((o) => matchesFilter(o, filter)).length;
    },
    addSeedOrg(data) {
      const rec = { _id: nextId(), status: ORGANIZATION_STATUSES.PENDING, ...data };
      organizations.push(rec);
      return rec;
    },
  };

  const InternshipModel = {
    async countDocuments(filter) {
      return internships.filter((i) => matchesFilter(i, filter)).length;
    },
    addSeedInternship(data) {
      const rec = { _id: nextId(), status: INTERNSHIP_STATUS.DRAFT, ...data };
      internships.push(rec);
      return rec;
    },
  };

  const ApplicationModel = {
    async countDocuments(filter) {
      return applications.filter((a) => matchesFilter(a, filter)).length;
    },
    addSeedApplication(data) {
      const rec = { _id: nextId(), status: APPLICATION_STATUS.APPLIED, ...data };
      applications.push(rec);
      return rec;
    },
  };

  return {
    users,
    studentProfiles,
    organizations,
    internships,
    applications,
    UserModel,
    StudentProfileModel,
    OrganizationModel,
    InternshipModel,
    ApplicationModel,
  };
}

function buildAdminApp({ envOverrides = {} } = {}) {
  const store = createInMemoryAdminStore();
  const effectiveEnv = { ...testEnv, ...envOverrides };

  const authenticate = createAuthenticateMiddleware({
    findUserById: (id) => store.UserModel.findById(id),
    getEnvConfig: () => effectiveEnv,
  });

  const requireAdmin = createRequireAdmin({
    getEnvConfig: () => effectiveEnv,
  });

  const adminService = createAdminService({
    UserModel: store.UserModel,
    StudentProfileModel: store.StudentProfileModel,
    OrganizationModel: store.OrganizationModel,
    InternshipModel: store.InternshipModel,
    ApplicationModel: store.ApplicationModel,
  });
  const adminController = createAdminController(adminService);
  const adminRouter = createAdminRouter(adminController, { authenticate, requireAdmin });

  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/v1/admin', adminRouter);
  app.use(errorHandler);

  return { app, store };
}

function cookieFor(user) {
  const token = generateAccessToken({ sub: user._id, role: user.role }, testEnv);
  return `${ACCESS_COOKIE_NAME}=${token}`;
}

test('Phase 8.1 Admin Auth & Empty DB: authorized admin gets zeroed stats and safe /me; non-admins/blocked/unauth rejected', async () => {
  const { app, store } = buildAdminApp();

  const adminUser = store.UserModel.addSeedUser({
    fullName: 'Platform Admin',
    email: 'admin@shadenza.test',
    role: ROLES.ADMIN,
    passwordHash: 'secret-bcrypt-hash',
    refreshTokenHash: 'secret-refresh-hash',
  });
  const blockedAdmin = store.UserModel.addSeedUser({
    fullName: 'Blocked Admin',
    email: 'blocked.admin@shadenza.test',
    role: ROLES.ADMIN,
    accountStatus: ACCOUNT_STATUSES.BLOCKED,
  });
  const studentUser = store.UserModel.addSeedUser({
    fullName: 'Student User',
    email: 'student@shadenza.test',
    role: ROLES.STUDENT,
  });
  const orgUser = store.UserModel.addSeedUser({
    fullName: 'Org User',
    email: 'org@shadenza.test',
    role: ROLES.ORGANIZATION,
  });

  // 2. Unauthenticated user rejected
  const unauthRes = await request(app).get('/api/v1/admin/dashboard/stats');
  assert.equal(unauthRes.statusCode, HTTP_STATUS.UNAUTHORIZED);

  // 3. Student rejected
  const studentRes = await request(app)
    .get('/api/v1/admin/dashboard/stats')
    .set('Cookie', cookieFor(studentUser));
  assert.equal(studentRes.statusCode, HTTP_STATUS.FORBIDDEN);

  // 4. Organization rejected
  const orgRes = await request(app)
    .get('/api/v1/admin/dashboard/stats')
    .set('Cookie', cookieFor(orgUser));
  assert.equal(orgRes.statusCode, HTTP_STATUS.FORBIDDEN);

  // 5. Blocked admin rejected
  const blockedAdminRes = await request(app)
    .get('/api/v1/admin/dashboard/stats')
    .set('Cookie', cookieFor(blockedAdmin));
  assert.equal(blockedAdminRes.statusCode, HTTP_STATUS.FORBIDDEN);

  // 1 & 8. Authorized admin gets safe /api/v1/admin/me without sensitive fields
  const meRes = await request(app)
    .get('/api/v1/admin/me')
    .set('Cookie', cookieFor(adminUser));
  assert.equal(meRes.statusCode, HTTP_STATUS.OK);
  assert.equal(meRes.body.data.admin.email, 'admin@shadenza.test');
  assert.equal(meRes.body.data.admin.role, ROLES.ADMIN);
  assert.equal(Object.hasOwn(meRes.body.data.admin, 'passwordHash'), false);
  assert.equal(Object.hasOwn(meRes.body.data.admin, 'refreshTokenHash'), false);

  // 7. Empty collections (0 orgs, 0 internships, 0 applications, 0 profiles) return valid zero values
  const emptyStatsRes = await request(app)
    .get('/api/v1/admin/dashboard/stats')
    .set('Cookie', cookieFor(adminUser));
  assert.equal(emptyStatsRes.statusCode, HTTP_STATUS.OK);
  assert.equal(emptyStatsRes.body.data.organizations.total, 0);
  assert.equal(emptyStatsRes.body.data.internships.total, 0);
  assert.equal(emptyStatsRes.body.data.applications.total, 0);
  assert.equal(emptyStatsRes.body.data.students.pending, 0);
});

test('Phase 8.1 Dashboard Stats: returns accurate model counts and enforces ADMIN_ALLOWED_EMAILS if set', async () => {
  const { app, store } = buildAdminApp({
    envOverrides: { ADMIN_ALLOWED_EMAILS: 'primary.admin@shadenza.test' },
  });

  const primaryAdmin = store.UserModel.addSeedUser({
    fullName: 'Primary Admin',
    email: 'primary.admin@shadenza.test',
    role: ROLES.ADMIN,
  });
  const unlistedAdmin = store.UserModel.addSeedUser({
    fullName: 'Unlisted Admin',
    email: 'unlisted.admin@shadenza.test',
    role: ROLES.ADMIN,
  });

  // Allowlist check
  const unlistedRes = await request(app)
    .get('/api/v1/admin/dashboard/stats')
    .set('Cookie', cookieFor(unlistedAdmin));
  assert.equal(unlistedRes.statusCode, HTTP_STATUS.FORBIDDEN);

  // Seed realistic platform data
  const s1 = store.UserModel.addSeedUser({ fullName: 'S1', email: 's1@ex.com', role: ROLES.STUDENT });
  const s2 = store.UserModel.addSeedUser({
    fullName: 'S2',
    email: 's2@ex.com',
    role: ROLES.STUDENT,
    accountStatus: ACCOUNT_STATUSES.BLOCKED,
  });
  store.StudentProfileModel.addSeedProfile({ user: s1._id, status: STUDENT_APPROVAL_STATUS.APPROVED });
  store.StudentProfileModel.addSeedProfile({ user: s2._id, status: STUDENT_APPROVAL_STATUS.PENDING });

  store.OrganizationModel.addSeedOrg({ status: ORGANIZATION_STATUSES.PENDING });
  store.OrganizationModel.addSeedOrg({ status: ORGANIZATION_STATUSES.APPROVED });
  store.OrganizationModel.addSeedOrg({ status: ORGANIZATION_STATUSES.REJECTED });
  store.OrganizationModel.addSeedOrg({ status: ORGANIZATION_STATUSES.BLOCKED });

  store.InternshipModel.addSeedInternship({ status: INTERNSHIP_STATUS.PENDING_REVIEW });
  store.InternshipModel.addSeedInternship({ status: INTERNSHIP_STATUS.PUBLISHED });
  store.InternshipModel.addSeedInternship({ status: INTERNSHIP_STATUS.PAUSED });
  store.InternshipModel.addSeedInternship({ status: INTERNSHIP_STATUS.CLOSED });

  store.ApplicationModel.addSeedApplication({ status: APPLICATION_STATUS.APPLIED });
  store.ApplicationModel.addSeedApplication({ status: APPLICATION_STATUS.SHORTLISTED });
  store.ApplicationModel.addSeedApplication({ status: APPLICATION_STATUS.SELECTED });
  store.ApplicationModel.addSeedApplication({ status: APPLICATION_STATUS.REJECTED });

  // 6. Accurate counts returned
  const statsRes = await request(app)
    .get('/api/v1/admin/dashboard/stats')
    .set('Cookie', cookieFor(primaryAdmin));
  assert.equal(statsRes.statusCode, HTTP_STATUS.OK);
  const { students, organizations, internships, applications, recentRegistrations } = statsRes.body.data;

  assert.equal(students.total, 2);
  assert.equal(students.active, 1);
  assert.equal(students.blocked, 1);
  assert.equal(students.pending, 1);
  assert.equal(students.approved, 1);

  assert.equal(organizations.total, 4);
  assert.equal(organizations.pending, 1);
  assert.equal(organizations.approved, 1);
  assert.equal(organizations.rejected, 1);
  assert.equal(organizations.blocked, 1);

  assert.equal(internships.total, 4);
  assert.equal(internships.pendingReview, 1);
  assert.equal(internships.published, 1);
  assert.equal(internships.paused, 1);
  assert.equal(internships.closed, 1);

  assert.equal(applications.total, 4);
  assert.equal(applications.applied, 1);
  assert.equal(applications.shortlisted, 1);
  assert.equal(applications.selected, 1);
  assert.equal(applications.rejected, 1);

  assert.equal(recentRegistrations.last7DaysStudents, 2);
  assert.equal(recentRegistrations.last30DaysTotal, 2);
});
