import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { HTTP_STATUS } from '../src/constants/httpStatus.js';
import { INTERNSHIP_STATUS } from '../src/constants/internshipStatus.js';
import { ROLES } from '../src/constants/roles.js';
import { createAdminController } from '../src/controllers/admin.controller.js';
import { createApplicationController } from '../src/controllers/application.controller.js';
import { createInternshipController } from '../src/controllers/internship.controller.js';
import { createAuthenticateMiddleware } from '../src/middlewares/auth.middleware.js';
import { errorHandler } from '../src/middlewares/error.middleware.js';
import { createRequireAdmin, createRequireApprovedOrganization } from '../src/middlewares/role.middleware.js';
import { sanitizeRequest } from '../src/middlewares/sanitize.middleware.js';
import { WORK_MODES } from '../src/models/Internship.js';
import { ORGANIZATION_STATUSES } from '../src/models/Organization.js';
import { STUDENT_APPROVAL_STATUS } from '../src/models/StudentProfile.js';
import { ACCOUNT_STATUSES, AUTH_PROVIDERS } from '../src/models/User.js';
import { createAdminRouter } from '../src/routes/v1/admin.routes.js';
import { createApplicationRouter } from '../src/routes/v1/application.routes.js';
import { createInternshipRouter } from '../src/routes/v1/internship.routes.js';
import { createAdminService } from '../src/services/admin.service.js';
import { createApplicationService } from '../src/services/application.service.js';
import { createInternshipService } from '../src/services/internship.service.js';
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
      if ('$gt' in cond && !(new Date(val).getTime() > new Date(cond.$gt).getTime())) return false;
      if ('$in' in cond && !cond.$in.some((item) => String(item) === String(val))) return false;
      continue;
    }
    if (String(val) !== String(cond)) return false;
  }
  return true;
}

function createPhase83Store() {
  const users = [];
  const studentProfiles = [];
  const organizations = [];
  const internships = [];
  const applications = [];
  const savedInternships = [];
  const auditLogs = [];

  function wrapDoc(collection, doc) {
    return {
      ...doc,
      async save() {
        const idx = collection.findIndex((x) => x._id === this._id);
        if (idx >= 0) {
          const updated = this.toObject();
          if (updated.organization && typeof updated.organization === 'object' && updated.organization._id) {
            updated.organization = updated.organization._id;
          }
          if (updated.createdBy && typeof updated.createdBy === 'object' && updated.createdBy._id) {
            updated.createdBy = updated.createdBy._id;
          }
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
          } else if (field === 'createdBy') {
            const u = users.find((x) => x._id === String(doc.createdBy));
            if (u) doc.createdBy = { _id: u._id, fullName: u.fullName, email: u.email };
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
          } else if (field === 'createdBy') {
            const u = users.find((x) => x._id === String(doc.createdBy));
            if (u) doc.createdBy = { _id: u._id, fullName: u.fullName, email: u.email };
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
    findById(id) {
      return singleQuery(users, users.find((u) => u._id === String(id)) || null);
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
    async findOne({ user }) {
      return studentProfiles.find((p) => p.user === String(user)) || null;
    },
    addSeedProfile(data) {
      const rec = {
        _id: nextId(),
        status: STUDENT_APPROVAL_STATUS.APPROVED,
        resumeUrl: 'https://cdn.example.com/cv.pdf',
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
        reviewedBy: null,
        reviewedAt: null,
        rejectionReason: null,
        createdAt: now,
        updatedAt: now,
        ...data,
      };
      internships.push(rec);
      return rec;
    },
  };

  const ApplicationModel = {
    async findOne(filter) {
      return applications.find((a) => matchesFilter(a, filter)) || null;
    },
    async create(data) {
      const rec = { _id: nextId(), createdAt: new Date(), ...data };
      applications.push(rec);
      return rec;
    },
  };

  const SavedInternshipModel = {
    async findOne(filter) {
      return savedInternships.find((s) => matchesFilter(s, filter)) || null;
    },
    async create(data) {
      const rec = { _id: nextId(), createdAt: new Date(), ...data };
      savedInternships.push(rec);
      return rec;
    },
    find(filter) {
      return listQuery(savedInternships, filter);
    },
  };

  const AuditLogModel = {
    async create(entry) {
      const rec = { _id: nextId(), createdAt: new Date(), ...entry };
      auditLogs.push(rec);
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
    auditLogs,
    UserModel,
    StudentProfileModel,
    OrganizationModel,
    InternshipModel,
    ApplicationModel,
    SavedInternshipModel,
    AuditLogModel,
  };
}

function buildPhase83App() {
  const store = createPhase83Store();
  const authenticate = createAuthenticateMiddleware({
    findUserById: (id) => store.UserModel.findById(id),
    getEnvConfig: () => testEnv,
  });
  const requireAdmin = createRequireAdmin({ getEnvConfig: () => testEnv });
  const requireApprovedOrganization = createRequireApprovedOrganization({
    findOrganizationByUser: (userId) => store.OrganizationModel.findOne({ user: userId }),
  });

  const adminService = createAdminService({
    UserModel: store.UserModel,
    StudentProfileModel: store.StudentProfileModel,
    OrganizationModel: store.OrganizationModel,
    InternshipModel: store.InternshipModel,
    ApplicationModel: store.ApplicationModel,
    AuditLogModel: store.AuditLogModel,
  });
  const adminRouter = createAdminRouter(createAdminController(adminService), {
    authenticate,
    requireAdmin,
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
  app.use('/api/v1/admin', adminRouter);
  app.use('/api/v1/internships', internshipRouter);
  app.use('/api/v1/applications', applicationRouter);
  app.use(errorHandler);

  return { app, store };
}

function cookieFor(user) {
  const token = generateAccessToken({ sub: user._id, role: user.role }, testEnv);
  return `${ACCESS_COOKIE_NAME}=${token}`;
}

test('Phase 8.3 Admin Internship Moderation: auth, listing, approve/reject/pause/resume/close, blocked/expired checks, public visibility & audit logs', async () => {
  const { app, store } = buildPhase83App();
  const future = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000);
  const past = new Date(Date.now() - 24 * 60 * 60 * 1000);

  const admin = store.UserModel.addSeedUser({
    fullName: 'Platform Admin',
    email: 'admin@shadenza.test',
    role: ROLES.ADMIN,
  });
  const student = store.UserModel.addSeedUser({
    fullName: 'Approved Student',
    email: 'stu@shadenza.test',
    role: ROLES.STUDENT,
  });
  store.StudentProfileModel.addSeedProfile({ user: student._id });

  const orgOwner1 = store.UserModel.addSeedUser({
    fullName: 'Org Owner 1',
    email: 'org1@shadenza.test',
    role: ROLES.ORGANIZATION,
  });
  const approvedOrg = store.OrganizationModel.addSeedOrg({
    user: orgOwner1._id,
    organizationName: 'NovaTech Labs',
    slug: 'novatech-labs',
    status: ORGANIZATION_STATUSES.APPROVED,
  });

  const orgOwner2 = store.UserModel.addSeedUser({
    fullName: 'Org Owner 2',
    email: 'org2@shadenza.test',
    role: ROLES.ORGANIZATION,
  });
  const blockedOrg = store.OrganizationModel.addSeedOrg({
    user: orgOwner2._id,
    organizationName: 'Blocked Tech',
    slug: 'blocked-tech',
    status: ORGANIZATION_STATUSES.BLOCKED,
  });

  const pendingIntern = store.InternshipModel.addSeedInternship({
    organization: approvedOrg._id,
    createdBy: orgOwner1._id,
    title: 'Backend Node.js Intern',
    slug: 'backend-node-intern',
    description: 'Build APIs.',
    category: 'Engineering',
    workMode: WORK_MODES.REMOTE,
    durationMonths: 3,
    applicationDeadline: future,
    status: INTERNSHIP_STATUS.PENDING_REVIEW,
  });

  const rejectTargetIntern = store.InternshipModel.addSeedInternship({
    organization: approvedOrg._id,
    createdBy: orgOwner1._id,
    title: 'Spam Listing',
    slug: 'spam-listing',
    description: 'Invalid role.',
    category: 'Marketing',
    workMode: WORK_MODES.ONSITE,
    durationMonths: 2,
    applicationDeadline: future,
    status: INTERNSHIP_STATUS.PENDING_REVIEW,
  });

  const blockedOrgIntern = store.InternshipModel.addSeedInternship({
    organization: blockedOrg._id,
    createdBy: orgOwner2._id,
    title: 'Blocked Org Listing',
    slug: 'blocked-org-listing',
    description: 'Blocked org.',
    category: 'Engineering',
    workMode: WORK_MODES.REMOTE,
    durationMonths: 3,
    applicationDeadline: future,
    status: INTERNSHIP_STATUS.PENDING_REVIEW,
  });

  const expiredIntern = store.InternshipModel.addSeedInternship({
    organization: approvedOrg._id,
    createdBy: orgOwner1._id,
    title: 'Expired Listing',
    slug: 'expired-listing',
    description: 'Past deadline.',
    category: 'Design',
    workMode: WORK_MODES.HYBRID,
    durationMonths: 3,
    applicationDeadline: past,
    status: INTERNSHIP_STATUS.PENDING_REVIEW,
  });

  const adminCookie = cookieFor(admin);
  const studentCookie = cookieFor(student);
  const orgCookie = cookieFor(orgOwner1);

  // 1. Auth checks
  assert.equal((await request(app).get('/api/v1/admin/internships')).statusCode, HTTP_STATUS.UNAUTHORIZED);
  assert.equal(
    (await request(app).get('/api/v1/admin/internships').set('Cookie', studentCookie)).statusCode,
    HTTP_STATUS.FORBIDDEN
  );
  assert.equal(
    (await request(app).get('/api/v1/admin/internships').set('Cookie', orgCookie)).statusCode,
    HTTP_STATUS.FORBIDDEN
  );

  // 2. Listing, pagination, filters, search by org name & title
  const listRes = await request(app)
    .get('/api/v1/admin/internships')
    .set('Cookie', adminCookie)
    .query({ search: 'NovaTech', category: 'Engineering', status: INTERNSHIP_STATUS.PENDING_REVIEW });
  assert.equal(listRes.statusCode, HTTP_STATUS.OK);
  assert.equal(listRes.body.data.internships.length, 1);
  assert.equal(listRes.body.data.internships[0].id, pendingIntern._id);

  // 3. Detail view
  const detailRes = await request(app)
    .get(`/api/v1/admin/internships/${pendingIntern._id}`)
    .set('Cookie', adminCookie);
  assert.equal(detailRes.statusCode, HTTP_STATUS.OK);
  assert.equal(detailRes.body.data.internship.organization.organizationName, 'NovaTech Labs');
  assert.equal(detailRes.body.data.internship.createdBy.email, 'org1@shadenza.test');

  // 4. Reject without reason fails; reject with reason succeeds
  const rejectNoReason = await request(app)
    .patch(`/api/v1/admin/internships/${rejectTargetIntern._id}/status`)
    .set('Cookie', adminCookie)
    .send({ status: INTERNSHIP_STATUS.REJECTED });
  assert.equal(rejectNoReason.statusCode, HTTP_STATUS.BAD_REQUEST);

  const rejectOk = await request(app)
    .patch(`/api/v1/admin/internships/${rejectTargetIntern._id}/status`)
    .set('Cookie', adminCookie)
    .send({ status: INTERNSHIP_STATUS.REJECTED, rejectionReason: 'Unverified stipend claim' });
  assert.equal(rejectOk.statusCode, HTTP_STATUS.OK);
  assert.equal(rejectOk.body.data.internship.status, INTERNSHIP_STATUS.REJECTED);
  assert.equal(rejectOk.body.data.internship.reviewedBy, admin._id);

  // 5. Rejected cannot be published again
  const republishRejected = await request(app)
    .patch(`/api/v1/admin/internships/${rejectTargetIntern._id}/status`)
    .set('Cookie', adminCookie)
    .send({ status: INTERNSHIP_STATUS.PUBLISHED });
  assert.equal(republishRejected.statusCode, HTTP_STATUS.BAD_REQUEST);

  // 6. Blocked organization internship cannot be published
  const publishBlockedOrg = await request(app)
    .patch(`/api/v1/admin/internships/${blockedOrgIntern._id}/status`)
    .set('Cookie', adminCookie)
    .send({ status: INTERNSHIP_STATUS.PUBLISHED });
  assert.equal(publishBlockedOrg.statusCode, HTTP_STATUS.BAD_REQUEST);

  // 7. Expired internship cannot be published
  const publishExpired = await request(app)
    .patch(`/api/v1/admin/internships/${expiredIntern._id}/status`)
    .set('Cookie', adminCookie)
    .send({ status: INTERNSHIP_STATUS.PUBLISHED });
  assert.equal(publishExpired.statusCode, HTTP_STATUS.BAD_REQUEST);

  // 8. Approve pending_review -> published (now visible publicly, saveable, applicable)
  const approveRes = await request(app)
    .patch(`/api/v1/admin/internships/${pendingIntern._id}/status`)
    .set('Cookie', adminCookie)
    .send({ status: INTERNSHIP_STATUS.PUBLISHED });
  assert.equal(approveRes.statusCode, HTTP_STATUS.OK);
  assert.equal(approveRes.body.data.internship.status, INTERNSHIP_STATUS.PUBLISHED);
  assert.ok(approveRes.body.data.internship.reviewedAt);

  assert.equal(
    (await request(app).get('/api/v1/internships')).body.data.internships.length,
    1
  );
  assert.equal(
    (await request(app).get(`/api/v1/internships/${pendingIntern._id}`)).statusCode,
    HTTP_STATUS.OK
  );

  // 9. Pause published -> paused (hidden from public, save, apply)
  const pauseRes = await request(app)
    .patch(`/api/v1/admin/internships/${pendingIntern._id}/status`)
    .set('Cookie', adminCookie)
    .send({ status: INTERNSHIP_STATUS.PAUSED });
  assert.equal(pauseRes.statusCode, HTTP_STATUS.OK);
  assert.equal((await request(app).get('/api/v1/internships')).body.data.internships.length, 0);
  assert.equal(
    (await request(app).get(`/api/v1/internships/${pendingIntern._id}`)).statusCode,
    HTTP_STATUS.NOT_FOUND
  );
  assert.equal(
    (
      await request(app)
        .post(`/api/v1/internships/${pendingIntern._id}/save`)
        .set('Cookie', studentCookie)
    ).statusCode,
    HTTP_STATUS.BAD_REQUEST
  );
  assert.equal(
    (
      await request(app)
        .post('/api/v1/applications')
        .set('Cookie', studentCookie)
        .send({ internshipId: pendingIntern._id })
    ).statusCode,
    HTTP_STATUS.BAD_REQUEST
  );

  // 10. Resume paused -> published, then block org -> immediately hidden from public, save, apply
  const resumeRes = await request(app)
    .patch(`/api/v1/admin/internships/${pendingIntern._id}/status`)
    .set('Cookie', adminCookie)
    .send({ status: INTERNSHIP_STATUS.PUBLISHED });
  assert.equal(resumeRes.statusCode, HTTP_STATUS.OK);

  approvedOrg.status = ORGANIZATION_STATUSES.BLOCKED;
  assert.equal((await request(app).get('/api/v1/internships')).body.data.internships.length, 0);
  assert.equal(
    (await request(app).get(`/api/v1/internships/${pendingIntern._id}`)).statusCode,
    HTTP_STATUS.NOT_FOUND
  );
  assert.equal(
    (
      await request(app)
        .post(`/api/v1/internships/${pendingIntern._id}/save`)
        .set('Cookie', studentCookie)
    ).statusCode,
    HTTP_STATUS.BAD_REQUEST
  );
  assert.equal(
    (
      await request(app)
        .post('/api/v1/applications')
        .set('Cookie', studentCookie)
        .send({ internshipId: pendingIntern._id })
    ).statusCode,
    HTTP_STATUS.BAD_REQUEST
  );

  // 11. Close internship -> terminal state (cannot re-publish)
  const closeRes = await request(app)
    .patch(`/api/v1/admin/internships/${pendingIntern._id}/status`)
    .set('Cookie', adminCookie)
    .send({ status: INTERNSHIP_STATUS.CLOSED });
  assert.equal(closeRes.statusCode, HTTP_STATUS.OK);

  const reopenClosed = await request(app)
    .patch(`/api/v1/admin/internships/${pendingIntern._id}/status`)
    .set('Cookie', adminCookie)
    .send({ status: INTERNSHIP_STATUS.PUBLISHED });
  assert.equal(reopenClosed.statusCode, HTTP_STATUS.BAD_REQUEST);

  // 12. AuditLog recorded every successful moderation action (reject, publish, pause, resume, close = 5)
  assert.equal(store.auditLogs.length, 5);
  assert.equal(store.auditLogs[0].admin, admin._id);
  assert.equal(store.auditLogs[0].targetType, 'Internship');
  assert.ok(store.auditLogs[0].createdAt);
});
