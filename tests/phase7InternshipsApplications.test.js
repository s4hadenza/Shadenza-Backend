import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { APPLICATION_STATUS } from '../src/constants/applicationStatus.js';
import { HTTP_STATUS } from '../src/constants/httpStatus.js';
import { INTERNSHIP_STATUS } from '../src/constants/internshipStatus.js';
import { ROLES } from '../src/constants/roles.js';
import { createApplicationController } from '../src/controllers/application.controller.js';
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
import { createInternshipRouter } from '../src/routes/v1/internship.routes.js';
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

let oidCounter = 1;
function nextObjectId() {
  const hex = (oidCounter++).toString(16).padStart(24, '0');
  return hex;
}

function matchesFilter(doc, filter = {}) {
  for (const [key, cond] of Object.entries(filter)) {
    if (key === '$or') {
      const anyMatch = cond.some((sub) => matchesFilter(doc, sub));
      if (!anyMatch) return false;
      continue;
    }

    const value = key.includes('.')
      ? key.split('.').reduce((acc, part) => (acc ? acc[part] : undefined), doc)
      : doc[key];

    if (cond instanceof RegExp) {
      if (Array.isArray(value)) {
        if (!value.some((item) => cond.test(String(item)))) return false;
      } else if (!cond.test(String(value ?? ''))) {
        return false;
      }
      continue;
    }

    if (cond && typeof cond === 'object' && !(cond instanceof Date) && !Array.isArray(cond)) {
      if ('$gt' in cond && !(new Date(value).getTime() > new Date(cond.$gt).getTime())) return false;
      if ('$gte' in cond && !(Number(value) >= Number(cond.$gte))) return false;
      if ('$lte' in cond && !(Number(value) <= Number(cond.$lte))) return false;
      if ('$in' in cond) {
        const list = cond.$in;
        const targetValues = Array.isArray(value) ? value : [value];
        const hit = targetValues.some((v) =>
          list.some((pattern) =>
            pattern instanceof RegExp ? pattern.test(String(v)) : String(v) === String(pattern)
          )
        );
        if (!hit) return false;
      }
      continue;
    }

    if (String(value) !== String(cond)) {
      return false;
    }
  }
  return true;
}

function createInMemoryPhase7Store() {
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
        const idx = collection.findIndex((item) => item._id === this._id);
        if (idx >= 0) {
          const updated = this.toObject();
          updated.updatedAt = new Date();
          Object.assign(collection[idx], updated);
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
        return this.toObject();
      },
    };
  }

  function makeSingleQuery(collection, found) {
    let doc = found ? wrapDoc(collection, found) : null;
    const queryObj = {
      populate(field) {
        if (doc) {
          if (field === 'organization') {
            const org = organizations.find((o) => o._id === String(doc.organization));
            if (org) doc.organization = { ...org };
          } else if (field === 'student') {
            const stu = users.find((u) => u._id === String(doc.student));
            if (stu) doc.student = { _id: stu._id, fullName: stu.fullName, email: stu.email };
          } else if (field === 'internship') {
            const intern = internships.find((i) => i._id === String(doc.internship));
            if (intern) doc.internship = { ...intern };
          }
        }
        return queryObj;
      },
      select() {
        return queryObj;
      },
      then(resolve, reject) {
        return Promise.resolve(doc).then(resolve, reject);
      },
    };
    return queryObj;
  }

  function makeListQuery(collection, filter) {
    let results = collection.filter((item) => matchesFilter(item, filter)).map((item) => wrapDoc(collection, item));
    let sortSpec = { createdAt: -1 };
    let skipCount = 0;
    let limitCount = results.length;

    const queryObj = {
      populate(field) {
        results = results.map((doc) => {
          if (field === 'organization') {
            const org = organizations.find((o) => o._id === String(doc.organization));
            if (org) doc.organization = { ...org };
          } else if (field === 'student') {
            const stu = users.find((u) => u._id === String(doc.student));
            if (stu) doc.student = { _id: stu._id, fullName: stu.fullName, email: stu.email };
          } else if (field === 'internship') {
            const intern = internships.find((i) => i._id === String(doc.internship));
            if (intern) doc.internship = { ...intern };
          }
          return doc;
        });
        return queryObj;
      },
      sort(spec) {
        sortSpec = spec;
        return queryObj;
      },
      skip(n) {
        skipCount = n;
        return queryObj;
      },
      limit(n) {
        limitCount = n;
        return queryObj;
      },
      then(resolve, reject) {
        const [[sortKey, sortDir]] = Object.entries(sortSpec);
        const sorted = [...results].sort((a, b) => {
          const av = new Date(a[sortKey] || 0).getTime();
          const bv = new Date(b[sortKey] || 0).getTime();
          return (av - bv) * sortDir;
        });
        const sliced = sorted.slice(skipCount, skipCount + limitCount);
        return Promise.resolve(sliced).then(resolve, reject);
      },
    };
    return queryObj;
  }

  const UserModel = {
    findById(id) {
      const found = users.find((u) => u._id === String(id)) || null;
      return makeSingleQuery(users, found);
    },
    addSeedUser(data) {
      const record = {
        _id: nextObjectId(),
        authProvider: AUTH_PROVIDERS.LOCAL,
        isEmailVerified: true,
        accountStatus: ACCOUNT_STATUSES.ACTIVE,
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
    async find(filter) {
      return studentProfiles.filter((p) => matchesFilter(p, filter));
    },
    addSeedProfile(data) {
      const record = {
        _id: nextObjectId(),
        status: STUDENT_APPROVAL_STATUS.APPROVED,
        resumeUrl: null,
        skills: [],
        ...data,
      };
      studentProfiles.push(record);
      return record;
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
      const record = {
        _id: nextObjectId(),
        status: ORGANIZATION_STATUSES.APPROVED,
        location: 'Remote',
        industry: 'Technology',
        orgType: 'Startup',
        ...data,
      };
      organizations.push(record);
      return record;
    },
  };

  const InternshipModel = {
    async create(data) {
      const now = new Date();
      const record = {
        _id: nextObjectId(),
        createdAt: now,
        updatedAt: now,
        rejectionReason: null,
        reviewedAt: null,
        ...data,
      };
      internships.push(record);
      return wrapDoc(internships, record);
    },
    find(filter) {
      return makeListQuery(internships, filter);
    },
    async countDocuments(filter) {
      return internships.filter((item) => matchesFilter(item, filter)).length;
    },
    findById(id) {
      const found = internships.find((i) => i._id === String(id)) || null;
      return makeSingleQuery(internships, found);
    },
  };

  const ApplicationModel = {
    async create(data) {
      const dup = applications.find(
        (a) => String(a.internship) === String(data.internship) && String(a.student) === String(data.student)
      );
      if (dup) {
        const err = new Error('Duplicate key');
        err.code = 11000;
        throw err;
      }
      const now = new Date();
      const record = {
        _id: nextObjectId(),
        statusUpdatedAt: null,
        statusUpdatedBy: null,
        createdAt: now,
        updatedAt: now,
        ...data,
      };
      applications.push(record);
      return wrapDoc(applications, record);
    },
    findOne(filter) {
      const found = applications.find((a) => matchesFilter(a, filter)) || null;
      return makeSingleQuery(applications, found);
    },
    find(filter) {
      return makeListQuery(applications, filter);
    },
    async countDocuments(filter) {
      return applications.filter((a) => matchesFilter(a, filter)).length;
    },
    findById(id) {
      const found = applications.find((a) => a._id === String(id)) || null;
      return makeSingleQuery(applications, found);
    },
  };

  const SavedInternshipModel = {
    async findOne(filter) {
      return savedInternships.find((s) => matchesFilter(s, filter)) || null;
    },
    async create(data) {
      const dup = savedInternships.find(
        (s) => String(s.student) === String(data.student) && String(s.internship) === String(data.internship)
      );
      if (dup) {
        const err = new Error('Duplicate key');
        err.code = 11000;
        throw err;
      }
      const record = { _id: nextObjectId(), createdAt: new Date(), ...data };
      savedInternships.push(record);
      return record;
    },
    async findOneAndDelete(filter) {
      const idx = savedInternships.findIndex((s) => matchesFilter(s, filter));
      if (idx < 0) return null;
      const [removed] = savedInternships.splice(idx, 1);
      return removed;
    },
    find(filter) {
      return makeListQuery(savedInternships, filter);
    },
    async countDocuments(filter) {
      return savedInternships.filter((s) => matchesFilter(s, filter)).length;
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

function buildPhase7App() {
  const store = createInMemoryPhase7Store();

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
  const internshipController = createInternshipController(internshipService);
  const internshipRouter = createInternshipRouter(internshipController, {
    authenticate,
    requireApprovedOrganization,
  });

  const applicationService = createApplicationService({
    ApplicationModel: store.ApplicationModel,
    InternshipModel: store.InternshipModel,
    StudentProfileModel: store.StudentProfileModel,
    OrganizationModel: store.OrganizationModel,
  });
  const applicationController = createApplicationController(applicationService);
  const applicationRouter = createApplicationRouter(applicationController, {
    authenticate,
    requireApprovedOrganization,
    rateLimiter: (_req, _res, next) => next(),
  });

  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use(sanitizeRequest);

  app.use('/api/v1/internships', internshipRouter);
  app.use('/api/v1/applications', applicationRouter);
  app.use(errorHandler);

  return { app, store };
}

function authCookieFor(user) {
  const token = generateAccessToken({ sub: user._id, role: user.role }, testEnv);
  return `${ACCESS_COOKIE_NAME}=${token}`;
}

test('Phase 7 Internship Management & Public Browsing: create, ownership, status lock, filters, and pagination', async () => {
  const { app, store } = buildPhase7App();
  const futureDeadline = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString();

  const orgOwner1 = store.UserModel.addSeedUser({
    fullName: 'Org One',
    email: 'org1@example.com',
    role: ROLES.ORGANIZATION,
  });
  const org1 = store.OrganizationModel.addSeedOrg({
    user: orgOwner1._id,
    organizationName: 'Alpha Tech',
    slug: 'alpha-tech',
    status: ORGANIZATION_STATUSES.APPROVED,
  });

  const orgOwner2 = store.UserModel.addSeedUser({
    fullName: 'Org Two',
    email: 'org2@example.com',
    role: ROLES.ORGANIZATION,
  });
  store.OrganizationModel.addSeedOrg({
    user: orgOwner2._id,
    organizationName: 'Beta Labs',
    slug: 'beta-labs',
    status: ORGANIZATION_STATUSES.APPROVED,
  });

  const pendingOrgUser = store.UserModel.addSeedUser({
    fullName: 'Pending Org',
    email: 'pending@example.com',
    role: ROLES.ORGANIZATION,
  });
  store.OrganizationModel.addSeedOrg({
    user: pendingOrgUser._id,
    organizationName: 'Pending Corp',
    slug: 'pending-corp',
    status: ORGANIZATION_STATUSES.PENDING,
  });

  const org1Cookie = authCookieFor(orgOwner1);
  const org2Cookie = authCookieFor(orgOwner2);
  const pendingCookie = authCookieFor(pendingOrgUser);

  // 2. Unapproved organization cannot create an internship
  const unapprovedRes = await request(app)
    .post('/api/v1/internships')
    .set('Cookie', pendingCookie)
    .send({
      title: 'Backend Developer Intern',
      description: 'Work on Node.js microservices and APIs.',
      category: 'Engineering',
      workMode: WORK_MODES.REMOTE,
      durationMonths: 3,
      applicationDeadline: futureDeadline,
    });
  assert.equal(unapprovedRes.statusCode, HTTP_STATUS.FORBIDDEN);

  // 4. Approved organization can publish its own internship directly on creation
  const selfPublishCreateRes = await request(app)
    .post('/api/v1/internships')
    .set('Cookie', org1Cookie)
    .send({
      title: 'Frontend React Intern',
      description: 'Work on Next.js web applications.',
      category: 'Engineering',
      workMode: WORK_MODES.REMOTE,
      durationMonths: 3,
      applicationDeadline: futureDeadline,
      status: INTERNSHIP_STATUS.PUBLISHED,
    });
  assert.equal(selfPublishCreateRes.statusCode, HTTP_STATUS.CREATED);
  assert.equal(selfPublishCreateRes.body.data.internship.status, INTERNSHIP_STATUS.PUBLISHED);

  // 1. Organization creates an internship (enters pending_review)
  const createRes = await request(app)
    .post('/api/v1/internships')
    .set('Cookie', org1Cookie)
    .send({
      title: 'Backend Node.js Intern',
      description: 'Build REST APIs with Express and MongoDB.',
      responsibilities: ['Write clean APIs', 'Write unit tests'],
      skills: ['Node.js', 'MongoDB'],
      category: 'Engineering',
      workMode: WORK_MODES.REMOTE,
      location: 'Remote',
      durationMonths: 3,
      stipend: { isPaid: true, amount: 1200, currency: 'USD' },
      openings: 2,
      applicationDeadline: futureDeadline,
      status: INTERNSHIP_STATUS.PENDING_REVIEW,
    });
  assert.equal(createRes.statusCode, HTTP_STATUS.CREATED);
  assert.equal(createRes.body.data.internship.status, INTERNSHIP_STATUS.PENDING_REVIEW);
  const pendingInternshipId = createRes.body.data.internship.id;

  // 3. Organization cannot modify another organization's internship
  const crossOrgUpdateRes = await request(app)
    .put(`/api/v1/internships/organization/my/${pendingInternshipId}`)
    .set('Cookie', org2Cookie)
    .send({ title: 'Hijacked Title' });
  assert.equal(crossOrgUpdateRes.statusCode, HTTP_STATUS.FORBIDDEN);

  // 4b. Approved organization can pause & re-publish via status endpoint, but cannot mark rejected
  const publishedId = selfPublishCreateRes.body.data.internship.id;
  const pauseStatusRes = await request(app)
    .patch(`/api/v1/internships/organization/my/${publishedId}/status`)
    .set('Cookie', org1Cookie)
    .send({ status: INTERNSHIP_STATUS.PAUSED });
  assert.equal(pauseStatusRes.statusCode, HTTP_STATUS.OK);
  assert.equal(pauseStatusRes.body.data.internship.status, INTERNSHIP_STATUS.PAUSED);

  const selfPublishStatusRes = await request(app)
    .patch(`/api/v1/internships/organization/my/${publishedId}/status`)
    .set('Cookie', org1Cookie)
    .send({ status: INTERNSHIP_STATUS.PUBLISHED });
  assert.equal(selfPublishStatusRes.statusCode, HTTP_STATUS.OK);
  assert.equal(selfPublishStatusRes.body.data.internship.status, INTERNSHIP_STATUS.PUBLISHED);

  const selfRejectStatusRes = await request(app)
    .patch(`/api/v1/internships/organization/my/${pendingInternshipId}/status`)
    .set('Cookie', org1Cookie)
    .send({ status: INTERNSHIP_STATUS.REJECTED });
  assert.equal(selfRejectStatusRes.statusCode, HTTP_STATUS.BAD_REQUEST);

  // Seed published and rejected internships for public API tests
  const publishedIntern = await store.InternshipModel.create({
    organization: org1._id,
    createdBy: orgOwner1._id,
    title: 'Cloud Backend Intern',
    slug: 'cloud-backend-intern-1',
    description: 'Deploy scalable services on cloud.',
    skills: ['Node.js', 'Docker'],
    category: 'Engineering',
    workMode: WORK_MODES.HYBRID,
    location: 'Bengaluru',
    durationMonths: 6,
    stipend: { isPaid: true, amount: 2000, currency: 'USD' },
    openings: 1,
    applicationDeadline: new Date(futureDeadline),
    status: INTERNSHIP_STATUS.PUBLISHED,
  });

  const rejectedIntern = await store.InternshipModel.create({
    organization: org1._id,
    createdBy: orgOwner1._id,
    title: 'Rejected Marketing Intern',
    slug: 'rejected-marketing-intern-1',
    description: 'Marketing internship.',
    skills: ['SEO'],
    category: 'Marketing',
    workMode: WORK_MODES.ONSITE,
    location: 'Mumbai',
    durationMonths: 2,
    openings: 1,
    applicationDeadline: new Date(futureDeadline),
    status: INTERNSHIP_STATUS.REJECTED,
  });

  // 5 & 6. Public API returns only approved & published internships, hides pending & rejected
  const publicListRes = await request(app).get('/api/v1/internships');
  assert.equal(publicListRes.statusCode, HTTP_STATUS.OK);
  assert.equal(publicListRes.body.data.internships.length, 2);
  const publicIds = publicListRes.body.data.internships.map((item) => item.id);
  assert.ok(publicIds.includes(publishedIntern._id));
  assert.ok(publicIds.includes(publishedId));

  const publicPendingRes = await request(app).get(`/api/v1/internships/${pendingInternshipId}`);
  assert.equal(publicPendingRes.statusCode, HTTP_STATUS.NOT_FOUND);

  const publicRejectedRes = await request(app).get(`/api/v1/internships/${rejectedIntern._id}`);
  assert.equal(publicRejectedRes.statusCode, HTTP_STATUS.NOT_FOUND);

  // 7. Internship filters and pagination work
  const filteredRes = await request(app)
    .get('/api/v1/internships')
    .query({
      category: 'Engineering',
      workMode: WORK_MODES.HYBRID,
      skills: 'Docker',
      search: 'Cloud',
      page: '1',
      limit: '5',
    });
  assert.equal(filteredRes.statusCode, HTTP_STATUS.OK);
  assert.equal(filteredRes.body.data.internships.length, 1);
  assert.equal(filteredRes.body.data.pagination.total, 1);
});

test('Phase 7 Student Applications, Org Applicant Management & Saved Internships', async () => {
  const { app, store } = buildPhase7App();
  const futureDeadline = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);

  const orgOwner1 = store.UserModel.addSeedUser({
    fullName: 'Org One',
    email: 'org1@example.com',
    role: ROLES.ORGANIZATION,
  });
  const org1 = store.OrganizationModel.addSeedOrg({
    user: orgOwner1._id,
    organizationName: 'Alpha Tech',
    slug: 'alpha-tech',
    status: ORGANIZATION_STATUSES.APPROVED,
  });

  const orgOwner2 = store.UserModel.addSeedUser({
    fullName: 'Org Two',
    email: 'org2@example.com',
    role: ROLES.ORGANIZATION,
  });
  store.OrganizationModel.addSeedOrg({
    user: orgOwner2._id,
    organizationName: 'Beta Labs',
    slug: 'beta-labs',
    status: ORGANIZATION_STATUSES.APPROVED,
  });

  const student1 = store.UserModel.addSeedUser({
    fullName: 'Student One',
    email: 'student1@example.com',
    role: ROLES.STUDENT,
  });
  store.StudentProfileModel.addSeedProfile({
    user: student1._id,
    status: STUDENT_APPROVAL_STATUS.APPROVED,
    resumeUrl: 'https://cdn.example.com/student1-saved-cv.pdf',
  });

  const student2 = store.UserModel.addSeedUser({
    fullName: 'Student Two',
    email: 'student2@example.com',
    role: ROLES.STUDENT,
  });
  store.StudentProfileModel.addSeedProfile({
    user: student2._id,
    status: STUDENT_APPROVAL_STATUS.APPROVED,
  });

  const publishedIntern = await store.InternshipModel.create({
    organization: org1._id,
    createdBy: orgOwner1._id,
    title: 'API Engineering Intern',
    slug: 'api-engineering-intern',
    description: 'Build APIs.',
    category: 'Engineering',
    workMode: WORK_MODES.REMOTE,
    durationMonths: 3,
    applicationDeadline: futureDeadline,
    status: INTERNSHIP_STATUS.PUBLISHED,
  });

  const draftIntern = await store.InternshipModel.create({
    organization: org1._id,
    createdBy: orgOwner1._id,
    title: 'Draft Intern',
    slug: 'draft-intern',
    description: 'Draft role.',
    category: 'Engineering',
    workMode: WORK_MODES.REMOTE,
    durationMonths: 3,
    applicationDeadline: futureDeadline,
    status: INTERNSHIP_STATUS.DRAFT,
  });

  const student1Cookie = authCookieFor(student1);
  const student2Cookie = authCookieFor(student2);
  const org1Cookie = authCookieFor(orgOwner1);
  const org2Cookie = authCookieFor(orgOwner2);

  // 16. Unauthorized users are rejected
  const unauthApplyRes = await request(app)
    .post('/api/v1/applications')
    .send({ internshipId: publishedIntern._id });
  assert.equal(unauthApplyRes.statusCode, HTTP_STATUS.UNAUTHORIZED);

  // 9. Student cannot apply to unpublished internships
  const draftApplyRes = await request(app)
    .post('/api/v1/applications')
    .set('Cookie', student1Cookie)
    .send({
      internshipId: draftIntern._id,
      resumeUrl: 'https://cdn.example.com/cv.pdf',
    });
  assert.equal(draftApplyRes.statusCode, HTTP_STATUS.BAD_REQUEST);

  // 12a. Student cannot mass-assign application status on submit
  const massAssignApplyRes = await request(app)
    .post('/api/v1/applications')
    .set('Cookie', student1Cookie)
    .send({
      internshipId: publishedIntern._id,
      status: APPLICATION_STATUS.SELECTED,
    });
  assert.equal(massAssignApplyRes.statusCode, HTTP_STATUS.BAD_REQUEST);

  // 8. Student can apply to eligible internship (falls back to saved profile resumeUrl)
  const applyRes = await request(app)
    .post('/api/v1/applications')
    .set('Cookie', student1Cookie)
    .send({
      internshipId: publishedIntern._id,
      coverNote: 'Excited to contribute!',
    });
  assert.equal(applyRes.statusCode, HTTP_STATUS.CREATED);
  assert.equal(applyRes.body.data.application.status, APPLICATION_STATUS.APPLIED);
  assert.equal(
    applyRes.body.data.application.resumeUrl,
    'https://cdn.example.com/student1-saved-cv.pdf'
  );
  const applicationId = applyRes.body.data.application.id;

  // 10. Duplicate applications are prevented
  const dupApplyRes = await request(app)
    .post('/api/v1/applications')
    .set('Cookie', student1Cookie)
    .send({ internshipId: publishedIntern._id });
  assert.equal(dupApplyRes.statusCode, HTTP_STATUS.CONFLICT);

  // 11. Student can view only their own applications
  const myAppsRes = await request(app)
    .get('/api/v1/applications/my')
    .set('Cookie', student1Cookie);
  assert.equal(myAppsRes.statusCode, HTTP_STATUS.OK);
  assert.equal(myAppsRes.body.data.applications.length, 1);

  const otherStudentAppRes = await request(app)
    .get(`/api/v1/applications/my/${applicationId}`)
    .set('Cookie', student2Cookie);
  assert.equal(otherStudentAppRes.statusCode, HTTP_STATUS.FORBIDDEN);

  // 12b. Student cannot modify application status
  const studentStatusRes = await request(app)
    .patch(`/api/v1/applications/organization/${applicationId}/status`)
    .set('Cookie', student1Cookie)
    .send({ status: APPLICATION_STATUS.SELECTED });
  assert.equal(studentStatusRes.statusCode, HTTP_STATUS.FORBIDDEN);

  // 13. Organization can view applicants for its own internships
  const orgAppsRes = await request(app)
    .get('/api/v1/applications/organization')
    .set('Cookie', org1Cookie);
  assert.equal(orgAppsRes.statusCode, HTTP_STATUS.OK);
  assert.equal(orgAppsRes.body.data.applications.length, 1);
  assert.equal(orgAppsRes.body.data.applications[0].student.email, 'student1@example.com');

  // 14. Organization cannot view another organization's applicants
  const crossOrgAppRes = await request(app)
    .get(`/api/v1/applications/organization/${applicationId}`)
    .set('Cookie', org2Cookie);
  assert.equal(crossOrgAppRes.statusCode, HTTP_STATUS.FORBIDDEN);

  // 15. Valid transition applied -> rejected, then invalid transition rejected -> selected
  const rejectRes = await request(app)
    .patch(`/api/v1/applications/organization/${applicationId}/status`)
    .set('Cookie', org1Cookie)
    .send({ status: APPLICATION_STATUS.REJECTED });
  assert.equal(rejectRes.statusCode, HTTP_STATUS.OK);
  assert.equal(rejectRes.body.data.application.status, APPLICATION_STATUS.REJECTED);
  assert.ok(rejectRes.body.data.application.statusUpdatedAt);

  const invalidTransitionRes = await request(app)
    .patch(`/api/v1/applications/organization/${applicationId}/status`)
    .set('Cookie', org1Cookie)
    .send({ status: APPLICATION_STATUS.SELECTED });
  assert.equal(invalidTransitionRes.statusCode, HTTP_STATUS.BAD_REQUEST);

  // 17. Saved internship duplicate prevention
  const saveRes = await request(app)
    .post(`/api/v1/internships/${publishedIntern._id}/save`)
    .set('Cookie', student1Cookie);
  assert.equal(saveRes.statusCode, HTTP_STATUS.CREATED);

  const dupSaveRes = await request(app)
    .post(`/api/v1/internships/${publishedIntern._id}/save`)
    .set('Cookie', student1Cookie);
  assert.equal(dupSaveRes.statusCode, HTTP_STATUS.CONFLICT);

  const savedListRes = await request(app)
    .get('/api/v1/internships/saved/my')
    .set('Cookie', student1Cookie);
  assert.equal(savedListRes.statusCode, HTTP_STATUS.OK);
  assert.equal(savedListRes.body.data.savedInternships.length, 1);

  const unsaveRes = await request(app)
    .delete(`/api/v1/internships/${publishedIntern._id}/save`)
    .set('Cookie', student1Cookie);
  assert.equal(unsaveRes.statusCode, HTTP_STATUS.OK);
});
