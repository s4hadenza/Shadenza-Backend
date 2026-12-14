import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { HTTP_STATUS } from '../src/constants/httpStatus.js';
import { ROLES } from '../src/constants/roles.js';
import { createAdminController } from '../src/controllers/admin.controller.js';
import { createAuthenticateMiddleware } from '../src/middlewares/auth.middleware.js';
import { errorHandler } from '../src/middlewares/error.middleware.js';
import { createRequireAdmin } from '../src/middlewares/role.middleware.js';
import { sanitizeRequest } from '../src/middlewares/sanitize.middleware.js';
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
    if (key === '$or') {
      if (!cond.some((sub) => matchesFilter(doc, sub))) return false;
      continue;
    }
    const val = doc[key];
    if (cond instanceof RegExp) {
      if (!cond.test(String(val ?? ''))) return false;
      continue;
    }
    if (cond && typeof cond === 'object' && !(cond instanceof Date) && !Array.isArray(cond)) {
      if ('$in' in cond && !cond.$in.some((item) => String(item) === String(val))) return false;
      continue;
    }
    if (String(val) !== String(cond)) return false;
  }
  return true;
}

function createPhase82Store() {
  const users = [];
  const studentProfiles = [];
  const organizations = [];
  const auditLogs = [];

  function wrapDoc(collection, doc, secretFields = []) {
    return {
      ...doc,
      async save() {
        const idx = collection.findIndex((x) => x._id === this._id);
        if (idx >= 0) {
          const updated = this.toObject();
          updated.updatedAt = new Date();
          Object.assign(collection[idx], updated);
        }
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
        const c = this.toObject();
        for (const f of secretFields) delete c[f];
        return c;
      },
    };
  }

  function makeSingleQuery(collection, found, secretFields = []) {
    let doc = found ? wrapDoc(collection, found, secretFields) : null;
    const q = {
      populate(field) {
        if (doc && field === 'user') {
          const owner = users.find((u) => u._id === String(doc.user));
          if (owner) {
            doc.user = {
              _id: owner._id,
              fullName: owner.fullName,
              email: owner.email,
              accountStatus: owner.accountStatus,
              isEmailVerified: owner.isEmailVerified,
            };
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

  function makeListQuery(collection, filter, secretFields = []) {
    let items = collection
      .filter((x) => matchesFilter(x, filter))
      .map((x) => wrapDoc(collection, x, secretFields));
    let sortSpec = { createdAt: -1 };
    let skipN = 0;
    let limitN = items.length || 50;
    const q = {
      populate(field) {
        if (field === 'user') {
          items = items.map((doc) => {
            const owner = users.find((u) => u._id === String(doc.user));
            if (owner) {
              doc.user = {
                _id: owner._id,
                fullName: owner.fullName,
                email: owner.email,
                accountStatus: owner.accountStatus,
                isEmailVerified: owner.isEmailVerified,
              };
            }
            return doc;
          });
        }
        return q;
      },
      select() {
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
    find(filter) {
      return makeListQuery(users, filter, ['passwordHash', 'refreshTokenHash']);
    },
    findById(id) {
      return makeSingleQuery(users, users.find((u) => u._id === String(id)) || null, [
        'passwordHash',
        'refreshTokenHash',
      ]);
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
        passwordHash: 'secret-pw-hash',
        refreshTokenHash: 'secret-rt-hash',
        createdAt: new Date(),
        ...data,
      };
      users.push(rec);
      return rec;
    },
  };

  const StudentProfileModel = {
    async find(filter) {
      return studentProfiles.filter((p) => matchesFilter(p, filter));
    },
    async findOne({ user }) {
      const found = studentProfiles.find((p) => p.user === String(user)) || null;
      return found ? wrapDoc(studentProfiles, found, ['resumePublicId']) : null;
    },
    async countDocuments(filter) {
      return studentProfiles.filter((p) => matchesFilter(p, filter)).length;
    },
    addSeedProfile(data) {
      const rec = {
        _id: nextId(),
        headline: 'Intern Candidate',
        university: 'IIT Delhi',
        degree: 'B.Tech',
        graduationYear: 2027,
        skills: ['Node.js'],
        resumePublicId: 'private-cloudinary-resume-id',
        status: STUDENT_APPROVAL_STATUS.PENDING,
        ...data,
      };
      studentProfiles.push(rec);
      return rec;
    },
  };

  const OrganizationModel = {
    find(filter) {
      return makeListQuery(organizations, filter, ['verificationDocPublicId']);
    },
    findById(id) {
      return makeSingleQuery(
        organizations,
        organizations.find((o) => o._id === String(id)) || null,
        ['verificationDocPublicId']
      );
    },
    async countDocuments(filter) {
      return organizations.filter((o) => matchesFilter(o, filter)).length;
    },
    addSeedOrg(data) {
      const rec = {
        _id: nextId(),
        status: ORGANIZATION_STATUSES.PENDING,
        verificationDocUrl: 'https://cdn.example.com/org-doc.pdf',
        verificationDocPublicId: 'private-cloudinary-org-doc-id',
        rejectionReason: null,
        approvedAt: null,
        createdAt: new Date(),
        ...data,
      };
      organizations.push(rec);
      return rec;
    },
  };

  const AuditLogModel = {
    async create(entry) {
      auditLogs.push(entry);
      return entry;
    },
  };

  return {
    users,
    studentProfiles,
    organizations,
    auditLogs,
    UserModel,
    StudentProfileModel,
    OrganizationModel,
    AuditLogModel,
  };
}

function buildPhase82App() {
  const store = createPhase82Store();
  const authenticate = createAuthenticateMiddleware({
    findUserById: (id) => store.UserModel.findById(id),
    getEnvConfig: () => testEnv,
  });
  const requireAdmin = createRequireAdmin({ getEnvConfig: () => testEnv });

  const adminService = createAdminService({
    UserModel: store.UserModel,
    StudentProfileModel: store.StudentProfileModel,
    OrganizationModel: store.OrganizationModel,
    AuditLogModel: store.AuditLogModel,
  });

  const adminRouter = createAdminRouter(createAdminController(adminService), {
    authenticate,
    requireAdmin,
  });

  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use(sanitizeRequest);
  app.use('/api/v1/admin', adminRouter);
  app.use(errorHandler);

  return { app, store };
}

function cookieFor(user) {
  const token = generateAccessToken({ sub: user._id, role: user.role }, testEnv);
  return `${ACCESS_COOKIE_NAME}=${token}`;
}

test('Phase 8.2 Admin Student Management: auth, filters, pagination, block/unblock, admin-protection, and privacy', async () => {
  const { app, store } = buildPhase82App();

  const admin = store.UserModel.addSeedUser({
    fullName: 'Admin User',
    email: 'admin@shadenza.test',
    role: ROLES.ADMIN,
  });
  const orgUser = store.UserModel.addSeedUser({
    fullName: 'Org User',
    email: 'org@shadenza.test',
    role: ROLES.ORGANIZATION,
  });
  const student1 = store.UserModel.addSeedUser({
    fullName: 'Aarav Sharma',
    email: 'aarav@college.edu',
    role: ROLES.STUDENT,
  });
  const student2 = store.UserModel.addSeedUser({
    fullName: 'Priya Verma',
    email: 'priya@college.edu',
    role: ROLES.STUDENT,
    accountStatus: ACCOUNT_STATUSES.BLOCKED,
  });
  store.StudentProfileModel.addSeedProfile({
    user: student1._id,
    status: STUDENT_APPROVAL_STATUS.APPROVED,
  });
  store.StudentProfileModel.addSeedProfile({
    user: student2._id,
    status: STUDENT_APPROVAL_STATUS.PENDING,
  });

  const adminCookie = cookieFor(admin);
  const studentCookie = cookieFor(student1);
  const orgCookie = cookieFor(orgUser);

  // Unauthorized & non-admin rejected
  assert.equal((await request(app).get('/api/v1/admin/students')).statusCode, HTTP_STATUS.UNAUTHORIZED);
  assert.equal(
    (await request(app).get('/api/v1/admin/students').set('Cookie', studentCookie)).statusCode,
    HTTP_STATUS.FORBIDDEN
  );
  assert.equal(
    (await request(app).get('/api/v1/admin/students').set('Cookie', orgCookie)).statusCode,
    HTTP_STATUS.FORBIDDEN
  );

  // Invalid MongoDB ID rejected
  const invalidIdRes = await request(app)
    .get('/api/v1/admin/students/not-an-id')
    .set('Cookie', adminCookie);
  assert.equal(invalidIdRes.statusCode, HTTP_STATUS.BAD_REQUEST);

  // List with pagination, search, accountStatus, approvalStatus filters
  const listRes = await request(app)
    .get('/api/v1/admin/students')
    .set('Cookie', adminCookie)
    .query({ search: 'Aarav', accountStatus: ACCOUNT_STATUSES.ACTIVE, approvalStatus: STUDENT_APPROVAL_STATUS.APPROVED });
  assert.equal(listRes.statusCode, HTTP_STATUS.OK);
  assert.equal(listRes.body.data.students.length, 1);
  assert.equal(listRes.body.data.pagination.total, 1);
  assert.equal(Object.hasOwn(listRes.body.data.students[0], 'passwordHash'), false);
  assert.equal(Object.hasOwn(listRes.body.data.students[0], 'refreshTokenHash'), false);
  assert.equal(Object.hasOwn(listRes.body.data.students[0].profile, 'resumePublicId'), false);

  // Detail endpoint
  const detailRes = await request(app)
    .get(`/api/v1/admin/students/${student1._id}`)
    .set('Cookie', adminCookie);
  assert.equal(detailRes.statusCode, HTTP_STATUS.OK);
  assert.equal(detailRes.body.data.student.email, 'aarav@college.edu');

  // Cannot modify admin account via student route
  const modifyAdminRes = await request(app)
    .patch(`/api/v1/admin/students/${admin._id}/status`)
    .set('Cookie', adminCookie)
    .send({ accountStatus: ACCOUNT_STATUSES.BLOCKED });
  assert.equal(modifyAdminRes.statusCode, HTTP_STATUS.FORBIDDEN);

  // Block student revokes refreshTokenHash; invalid same-status transition rejected
  const blockRes = await request(app)
    .patch(`/api/v1/admin/students/${student1._id}/status`)
    .set('Cookie', adminCookie)
    .send({ accountStatus: ACCOUNT_STATUSES.BLOCKED, reason: 'Policy violation' });
  assert.equal(blockRes.statusCode, HTTP_STATUS.OK);
  assert.equal(blockRes.body.data.student.accountStatus, ACCOUNT_STATUSES.BLOCKED);
  assert.equal(student1.refreshTokenHash, null);

  const dupBlockRes = await request(app)
    .patch(`/api/v1/admin/students/${student1._id}/status`)
    .set('Cookie', adminCookie)
    .send({ accountStatus: ACCOUNT_STATUSES.BLOCKED });
  assert.equal(dupBlockRes.statusCode, HTTP_STATUS.BAD_REQUEST);

  // Unblock student
  const unblockRes = await request(app)
    .patch(`/api/v1/admin/students/${student1._id}/status`)
    .set('Cookie', adminCookie)
    .send({ accountStatus: ACCOUNT_STATUSES.ACTIVE });
  assert.equal(unblockRes.statusCode, HTTP_STATUS.OK);
  assert.equal(unblockRes.body.data.student.accountStatus, ACCOUNT_STATUSES.ACTIVE);
});

test('Phase 8.2 Admin Organization Management: list, detail, approve, reject with reason, block/unblock, and invalid transitions', async () => {
  const { app, store } = buildPhase82App();

  const admin = store.UserModel.addSeedUser({
    fullName: 'Admin User',
    email: 'admin@shadenza.test',
    role: ROLES.ADMIN,
  });
  const owner1 = store.UserModel.addSeedUser({
    fullName: 'Owner One',
    email: 'owner1@acme.io',
    role: ROLES.ORGANIZATION,
  });
  const owner2 = store.UserModel.addSeedUser({
    fullName: 'Owner Two',
    email: 'owner2@beta.io',
    role: ROLES.ORGANIZATION,
  });

  const org1 = store.OrganizationModel.addSeedOrg({
    user: owner1._id,
    organizationName: 'Acme Robotics',
    slug: 'acme-robotics',
    status: ORGANIZATION_STATUSES.PENDING,
  });
  const org2 = store.OrganizationModel.addSeedOrg({
    user: owner2._id,
    organizationName: 'Beta Cloud',
    slug: 'beta-cloud',
    status: ORGANIZATION_STATUSES.PENDING,
  });

  const adminCookie = cookieFor(admin);

  // Search & filter organizations
  const listRes = await request(app)
    .get('/api/v1/admin/organizations')
    .set('Cookie', adminCookie)
    .query({ status: ORGANIZATION_STATUSES.PENDING, search: 'owner1@acme.io' });
  assert.equal(listRes.statusCode, HTTP_STATUS.OK);
  assert.equal(listRes.body.data.organizations.length, 1);
  assert.equal(listRes.body.data.organizations[0].organizationName, 'Acme Robotics');

  // Detail exposes verificationDocUrl but hides verificationDocPublicId & owner secrets
  const detailRes = await request(app)
    .get(`/api/v1/admin/organizations/${org1._id}`)
    .set('Cookie', adminCookie);
  assert.equal(detailRes.statusCode, HTTP_STATUS.OK);
  assert.equal(detailRes.body.data.organization.verificationDocUrl, 'https://cdn.example.com/org-doc.pdf');
  assert.equal(Object.hasOwn(detailRes.body.data.organization, 'verificationDocPublicId'), false);
  assert.equal(Object.hasOwn(detailRes.body.data.organization.user, 'passwordHash'), false);

  // Reject without reason fails validation
  const rejectNoReasonRes = await request(app)
    .patch(`/api/v1/admin/organizations/${org2._id}/status`)
    .set('Cookie', adminCookie)
    .send({ status: ORGANIZATION_STATUSES.REJECTED });
  assert.equal(rejectNoReasonRes.statusCode, HTTP_STATUS.BAD_REQUEST);

  // Reject pending org with reason succeeds
  const rejectRes = await request(app)
    .patch(`/api/v1/admin/organizations/${org2._id}/status`)
    .set('Cookie', adminCookie)
    .send({ status: ORGANIZATION_STATUSES.REJECTED, rejectionReason: 'Invalid registration document' });
  assert.equal(rejectRes.statusCode, HTTP_STATUS.OK);
  assert.equal(rejectRes.body.data.organization.status, ORGANIZATION_STATUSES.REJECTED);
  assert.equal(
    rejectRes.body.data.organization.rejectionReason,
    'Invalid registration document'
  );

  // Invalid transition from rejected -> approved is blocked
  const invalidRejectedTransition = await request(app)
    .patch(`/api/v1/admin/organizations/${org2._id}/status`)
    .set('Cookie', adminCookie)
    .send({ status: ORGANIZATION_STATUSES.APPROVED });
  assert.equal(invalidRejectedTransition.statusCode, HTTP_STATUS.BAD_REQUEST);

  // Approve pending org -> sets approvedAt
  const approveRes = await request(app)
    .patch(`/api/v1/admin/organizations/${org1._id}/status`)
    .set('Cookie', adminCookie)
    .send({ status: ORGANIZATION_STATUSES.APPROVED });
  assert.equal(approveRes.statusCode, HTTP_STATUS.OK);
  assert.equal(approveRes.body.data.organization.status, ORGANIZATION_STATUSES.APPROVED);
  assert.ok(approveRes.body.data.organization.approvedAt);

  // Invalid transition approved -> pending rejected
  const invalidApprovedToPending = await request(app)
    .patch(`/api/v1/admin/organizations/${org1._id}/status`)
    .set('Cookie', adminCookie)
    .send({ status: ORGANIZATION_STATUSES.PENDING });
  assert.equal(invalidApprovedToPending.statusCode, HTTP_STATUS.BAD_REQUEST);

  // Block approved org, then unblock back to approved
  const blockOrgRes = await request(app)
    .patch(`/api/v1/admin/organizations/${org1._id}/status`)
    .set('Cookie', adminCookie)
    .send({ status: ORGANIZATION_STATUSES.BLOCKED });
  assert.equal(blockOrgRes.statusCode, HTTP_STATUS.OK);
  assert.equal(blockOrgRes.body.data.organization.status, ORGANIZATION_STATUSES.BLOCKED);

  const unblockOrgRes = await request(app)
    .patch(`/api/v1/admin/organizations/${org1._id}/status`)
    .set('Cookie', adminCookie)
    .send({ status: ORGANIZATION_STATUSES.APPROVED });
  assert.equal(unblockOrgRes.statusCode, HTTP_STATUS.OK);
  assert.equal(unblockOrgRes.body.data.organization.status, ORGANIZATION_STATUSES.APPROVED);

  // Invalid ID rejected
  const badIdRes = await request(app)
    .patch('/api/v1/admin/organizations/bad-id/status')
    .set('Cookie', adminCookie)
    .send({ status: ORGANIZATION_STATUSES.APPROVED });
  assert.equal(badIdRes.statusCode, HTTP_STATUS.BAD_REQUEST);
});
