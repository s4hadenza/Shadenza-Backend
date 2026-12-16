import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { HTTP_STATUS } from '../src/constants/httpStatus.js';
import { ROLES } from '../src/constants/roles.js';
import { createOrganizationController } from '../src/controllers/organization.controller.js';
import { createStudentController } from '../src/controllers/student.controller.js';
import { createAuthenticateMiddleware } from '../src/middlewares/auth.middleware.js';
import { errorHandler } from '../src/middlewares/error.middleware.js';
import { createRequireApprovedOrganization } from '../src/middlewares/role.middleware.js';
import { sanitizeRequest } from '../src/middlewares/sanitize.middleware.js';
import { ORGANIZATION_STATUSES } from '../src/models/Organization.js';
import { STUDENT_APPROVAL_STATUS } from '../src/models/StudentProfile.js';
import { ACCOUNT_STATUSES, AUTH_PROVIDERS } from '../src/models/User.js';
import { createOrganizationRouter } from '../src/routes/v1/organization.routes.js';
import { createStudentRouter } from '../src/routes/v1/student.routes.js';
import { createOrganizationService } from '../src/services/organization.service.js';
import { createStudentService } from '../src/services/student.service.js';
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

function createInMemoryProfileStore() {
  const users = [];
  const studentProfiles = [];
  const organizations = [];
  let seq = 1;

  function wrapDoc(collection, doc, secretFields = []) {
    return {
      ...doc,
      async save() {
        const idx = collection.findIndex((item) => item._id === this._id);
        if (idx >= 0) {
          Object.assign(collection[idx], this.toObject());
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
        for (const field of secretFields) {
          delete copy[field];
        }
        return copy;
      },
    };
  }

  const UserModel = {
    findById(id) {
      const found = users.find((u) => u._id === String(id)) || null;
      const wrapped = found ? wrapDoc(users, found, ['passwordHash', 'refreshTokenHash']) : null;
      return {
        select: async () => wrapped,
        then: (resolve, reject) => Promise.resolve(wrapped).then(resolve, reject),
      };
    },
    addSeedUser(data) {
      const record = {
        _id: `user-${seq++}`,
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
      const found = studentProfiles.find((p) => p.user === String(user)) || null;
      return found ? wrapDoc(studentProfiles, found, ['resumePublicId']) : null;
    },
    async create(data) {
      const record = {
        _id: `student-${seq++}`,
        headline: '',
        bio: '',
        university: '',
        degree: '',
        graduationYear: null,
        skills: [],
        interests: [],
        location: '',
        portfolioUrl: null,
        linkedinUrl: null,
        githubUrl: null,
        resumeUrl: null,
        resumePublicId: null,
        phone: null,
        availability: '',
        status: STUDENT_APPROVAL_STATUS.PENDING,
        rejectionReason: null,
        approvedAt: null,
        ...data,
      };
      studentProfiles.push(record);
      return wrapDoc(studentProfiles, record, ['resumePublicId']);
    },
  };

  const OrganizationModel = {
    async findOne({ user }) {
      const found = organizations.find((o) => o.user === String(user)) || null;
      return found ? wrapDoc(organizations, found, ['verificationDocPublicId']) : null;
    },
    addSeedOrg(data) {
      const record = {
        _id: `org-${seq++}`,
        description: '',
        website: null,
        industry: '',
        orgType: '',
        companySize: '',
        location: '',
        logoUrl: null,
        verificationDocUrl: null,
        verificationDocPublicId: null,
        contactEmail: null,
        contactPhone: null,
        status: ORGANIZATION_STATUSES.PENDING,
        rejectionReason: null,
        approvedAt: null,
        ...data,
      };
      organizations.push(record);
      return record;
    },
  };

  return { users, studentProfiles, organizations, UserModel, StudentProfileModel, OrganizationModel };
}

function buildPhase6App() {
  const store = createInMemoryProfileStore();

  const authenticate = createAuthenticateMiddleware({
    findUserById: (id) => store.UserModel.findById(id),
    getEnvConfig: () => testEnv,
  });

  const requireApprovedOrganization = createRequireApprovedOrganization({
    findOrganizationByUser: (userId) => store.OrganizationModel.findOne({ user: userId }),
  });

  const studentService = createStudentService({ StudentProfileModel: store.StudentProfileModel });
  const studentController = createStudentController(studentService);
  const studentRouter = createStudentRouter(studentController, { authenticate });

  const organizationService = createOrganizationService({
    OrganizationModel: store.OrganizationModel,
  });
  const organizationController = createOrganizationController(organizationService);
  const organizationRouter = createOrganizationRouter(organizationController, { authenticate });

  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use(sanitizeRequest);

  app.use('/api/v1/student', studentRouter);
  app.use('/api/v1/students', studentRouter);
  app.use('/api/v1/organization', organizationRouter);
  app.use('/api/v1/organizations', organizationRouter);

  // Sample approved-only route to verify pending/rejected restriction remains enforced
  app.post('/api/v1/organization/approved-only-check', authenticate, requireApprovedOrganization, (_req, res) => {
    res.status(HTTP_STATUS.OK).json({ success: true });
  });

  app.use(errorHandler);

  return { app, store };
}

function authCookieFor(user) {
  const token = generateAccessToken({ sub: user._id, role: user.role }, testEnv);
  return `${ACCESS_COOKIE_NAME}=${token}`;
}

test('Phase 6 Student Profile APIs: retrieve, auto-create, update, isolation, and validation', async () => {
  const { app, store } = buildPhase6App();

  const studentA = store.UserModel.addSeedUser({
    fullName: 'Student A',
    email: 'student.a@example.com',
    role: ROLES.STUDENT,
  });
  const studentB = store.UserModel.addSeedUser({
    fullName: 'Student B',
    email: 'student.b@example.com',
    role: ROLES.STUDENT,
  });
  await store.StudentProfileModel.create({
    user: studentB._id,
    headline: 'Student B Private Headline',
    resumePublicId: 'secret-b-id',
  });

  const cookieA = authCookieFor(studentA);

  // 1. Student can retrieve own profile (safely auto-created if missing)
  const getRes = await request(app)
    .get('/api/v1/student/profile')
    .set('Cookie', cookieA);
  assert.equal(getRes.statusCode, HTTP_STATUS.OK);
  assert.equal(getRes.body.success, true);
  assert.equal(getRes.body.data.profile.user, studentA._id);
  assert.equal(Object.hasOwn(getRes.body.data.profile, 'resumePublicId'), false);

  // 1b. Student cannot save profile without a resume
  const missingResumeRes = await request(app)
    .put('/api/v1/student/profile')
    .set('Cookie', cookieA)
    .send({ headline: 'Trying to save without resume' });
  assert.equal(missingResumeRes.statusCode, HTTP_STATUS.BAD_REQUEST);
  assert.match(missingResumeRes.body.message, /resume is compulsory/i);

  // 2. Student can update own profile when resume is present
  const updateRes = await request(app)
    .put('/api/v1/student/profile')
    .set('Cookie', cookieA)
    .send({
      headline: 'Full-Stack Intern Candidate',
      bio: 'Passionate about Node.js and distributed systems.',
      university: 'IIT Delhi',
      degree: 'B.Tech CSE',
      graduationYear: 2027,
      skills: ['Node.js', 'MongoDB'],
      interests: ['Backend', 'Cloud'],
      location: 'New Delhi',
      portfolioUrl: 'https://studenta.dev',
      linkedinUrl: 'https://linkedin.com/in/studenta',
      githubUrl: 'https://github.com/studenta',
      resumeUrl: 'https://cdn.example.com/studenta-resume.pdf',
      availability: 'Immediate',
    });

  assert.equal(updateRes.statusCode, HTTP_STATUS.OK);
  assert.equal(updateRes.body.data.profile.headline, 'Full-Stack Intern Candidate');
  assert.deepEqual(updateRes.body.data.profile.interests, ['Backend', 'Cloud']);
  assert.equal(updateRes.body.data.profile.availability, 'Immediate');

  // 2b. Student can edit other fields later once resume is already saved in profile
  const partialUpdateWithSavedResume = await request(app)
    .put('/api/v1/student/profile')
    .set('Cookie', cookieA)
    .send({ headline: 'Updated Candidate Headline' });
  assert.equal(partialUpdateWithSavedResume.statusCode, HTTP_STATUS.OK);
  assert.equal(
    partialUpdateWithSavedResume.body.data.profile.resumeUrl,
    'https://cdn.example.com/studenta-resume.pdf'
  );

  // 2c. Student cannot delete resume (null or empty) and save profile
  const deleteResumeNullRes = await request(app)
    .put('/api/v1/student/profile')
    .set('Cookie', cookieA)
    .send({ headline: 'Still trying', resumeUrl: null });
  assert.equal(deleteResumeNullRes.statusCode, HTTP_STATUS.BAD_REQUEST);
  assert.match(deleteResumeNullRes.body.message, /resume is compulsory/i);

  const deleteResumeEmptyRes = await request(app)
    .put('/api/v1/student/profile')
    .set('Cookie', cookieA)
    .send({ headline: 'Still trying', resumeUrl: '' });
  assert.equal(deleteResumeEmptyRes.statusCode, HTTP_STATUS.BAD_REQUEST);
  assert.match(deleteResumeEmptyRes.body.message, /resume is compulsory/i);

  // 3. Student cannot access another student's profile (always scoped to authenticated user)
  const afterGetA = await request(app)
    .get('/api/v1/student/profile')
    .set('Cookie', cookieA);
  assert.equal(afterGetA.body.data.profile.user, studentA._id);
  assert.notEqual(afterGetA.body.data.profile.headline, 'Student B Private Headline');

  // 10. Invalid profile data is rejected
  const invalidRes = await request(app)
    .put('/api/v1/student/profile')
    .set('Cookie', cookieA)
    .send({
      resumeUrl: 'ftp://invalid-scheme.com/resume.pdf',
      graduationYear: 1800,
    });
  assert.equal(invalidRes.statusCode, HTTP_STATUS.BAD_REQUEST);

  // 11. Mass assignment attempts are rejected
  const massAssignRes = await request(app)
    .put('/api/v1/student/profile')
    .set('Cookie', cookieA)
    .send({
      headline: 'Updated',
      user: studentB._id,
      role: ROLES.ADMIN,
      status: STUDENT_APPROVAL_STATUS.APPROVED,
      isEmailVerified: true,
      accountStatus: ACCOUNT_STATUSES.ACTIVE,
    });
  assert.equal(massAssignRes.statusCode, HTTP_STATUS.BAD_REQUEST);
});

test('Phase 6 Organization Profile APIs: retrieve, update, status lock, role isolation, and auth checks', async () => {
  const { app, store } = buildPhase6App();

  const studentUser = store.UserModel.addSeedUser({
    fullName: 'Student User',
    email: 'student@example.com',
    role: ROLES.STUDENT,
  });

  const orgUser = store.UserModel.addSeedUser({
    fullName: 'Org Owner',
    email: 'owner@acme.io',
    role: ROLES.ORGANIZATION,
  });
  const orgRecord = store.OrganizationModel.addSeedOrg({
    user: orgUser._id,
    organizationName: 'Acme Corp',
    slug: 'acme-corp',
    status: ORGANIZATION_STATUSES.PENDING,
    verificationDocPublicId: 'private-doc-storage-id-123',
  });

  const blockedOrgUser = store.UserModel.addSeedUser({
    fullName: 'Blocked Org Owner',
    email: 'blocked@acme.io',
    role: ROLES.ORGANIZATION,
  });
  store.OrganizationModel.addSeedOrg({
    user: blockedOrgUser._id,
    organizationName: 'Blocked Corp',
    slug: 'blocked-corp',
    status: ORGANIZATION_STATUSES.BLOCKED,
  });

  const orgCookie = authCookieFor(orgUser);
  const studentCookie = authCookieFor(studentUser);
  const blockedOrgCookie = authCookieFor(blockedOrgUser);

  // 9. Unauthenticated requests are rejected
  const unauthStudentGet = await request(app).get('/api/v1/student/profile');
  assert.equal(unauthStudentGet.statusCode, HTTP_STATUS.UNAUTHORIZED);
  const unauthOrgGet = await request(app).get('/api/v1/organization/profile');
  assert.equal(unauthOrgGet.statusCode, HTTP_STATUS.UNAUTHORIZED);

  // 7. Student cannot access organization profile
  const studentToOrgRes = await request(app)
    .get('/api/v1/organization/profile')
    .set('Cookie', studentCookie);
  assert.equal(studentToOrgRes.statusCode, HTTP_STATUS.FORBIDDEN);

  // 8. Organization cannot access student profile
  const orgToStudentRes = await request(app)
    .get('/api/v1/student/profile')
    .set('Cookie', orgCookie);
  assert.equal(orgToStudentRes.statusCode, HTTP_STATUS.FORBIDDEN);

  // 4. Organization can retrieve own profile without exposing internal doc storage ID
  const getOrgRes = await request(app)
    .get('/api/v1/organization/profile')
    .set('Cookie', orgCookie);
  assert.equal(getOrgRes.statusCode, HTTP_STATUS.OK);
  assert.equal(getOrgRes.body.data.organization.organizationName, 'Acme Corp');
  assert.equal(Object.hasOwn(getOrgRes.body.data.organization, 'verificationDocPublicId'), false);

  // 5. Organization can update own profile
  const updateOrgRes = await request(app)
    .put('/api/v1/organization/profile')
    .set('Cookie', orgCookie)
    .send({
      organizationName: 'Acme Labs International',
      workEmail: 'talent@acme.io',
      website: 'https://acme.io',
      orgType: 'Technology Startup',
      about: 'Building developer infrastructure.',
      location: 'Bengaluru',
      phone: '+91 98765 43210',
      logoUrl: 'https://cdn.acme.io/logo.png',
      verificationDocUrl: 'https://cdn.acme.io/registration.pdf',
    });

  assert.equal(updateOrgRes.statusCode, HTTP_STATUS.OK);
  assert.equal(updateOrgRes.body.data.organization.organizationName, 'Acme Labs International');
  assert.equal(updateOrgRes.body.data.organization.workEmail, 'talent@acme.io');
  assert.equal(updateOrgRes.body.data.organization.orgType, 'Technology Startup');
  assert.equal(updateOrgRes.body.data.organization.about, 'Building developer infrastructure.');
  assert.equal(updateOrgRes.body.data.organization.phone, '+91 98765 43210');
  assert.equal(
    updateOrgRes.body.data.organization.verificationDocUrl,
    'https://cdn.acme.io/registration.pdf'
  );
  assert.equal(updateOrgRes.body.data.organization.status, ORGANIZATION_STATUSES.PENDING);

  // 6. Organization cannot change approval status / self-approve
  const selfApproveRes = await request(app)
    .put('/api/v1/organization/profile')
    .set('Cookie', orgCookie)
    .send({
      organizationName: 'Acme Labs International',
      status: ORGANIZATION_STATUSES.APPROVED,
    });
  assert.equal(selfApproveRes.statusCode, HTTP_STATUS.BAD_REQUEST);
  assert.equal(orgRecord.status, ORGANIZATION_STATUSES.PENDING);

  // Pending organization restriction remains enforced on approved-only routes
  const approvedOnlyRes = await request(app)
    .post('/api/v1/organization/approved-only-check')
    .set('Cookie', orgCookie);
  assert.equal(approvedOnlyRes.statusCode, HTTP_STATUS.FORBIDDEN);

  // Blocked organization is rejected from profile access
  const blockedOrgRes = await request(app)
    .get('/api/v1/organization/profile')
    .set('Cookie', blockedOrgCookie);
  assert.equal(blockedOrgRes.statusCode, HTTP_STATUS.FORBIDDEN);

  // 10 & 11. Invalid organization data and mass assignment rejected
  const invalidOrgRes = await request(app)
    .put('/api/v1/organization/profile')
    .set('Cookie', orgCookie)
    .send({
      website: 'not-a-valid-url',
      verificationDocPublicId: 'tampered',
    });
  assert.equal(invalidOrgRes.statusCode, HTTP_STATUS.BAD_REQUEST);
});
