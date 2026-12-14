import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { uploadBufferToCloudinary } from '../src/config/cloudinary.js';
import { HTTP_STATUS } from '../src/constants/httpStatus.js';
import { ROLES } from '../src/constants/roles.js';
import { createOrganizationController } from '../src/controllers/organization.controller.js';
import { createStudentController } from '../src/controllers/student.controller.js';
import { errorHandler, notFoundHandler } from '../src/middlewares/error.middleware.js';
import { ORGANIZATION_STATUSES } from '../src/models/Organization.js';
import { createOrganizationRouter } from '../src/routes/v1/organization.routes.js';
import { createStudentRouter } from '../src/routes/v1/student.routes.js';
import { createOrganizationService } from '../src/services/organization.service.js';
import { createStudentService } from '../src/services/student.service.js';

const PDF_BYTES = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF');
const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);

function buildUploadTestApp() {
  const profiles = [
    {
      _id: 'prof-1',
      user: 'student-1',
      resumeUrl: null,
      resumePublicId: null,
      skills: [],
      interests: [],
      status: 'pending',
      async save() {
        return this;
      },
      toJSON() {
        return { ...this };
      },
    },
  ];

  const orgs = [
    {
      _id: 'org-1',
      user: 'org-user-1',
      organizationName: 'TechNova Labs',
      slug: 'technova-labs',
      logoUrl: null,
      verificationDocUrl: null,
      verificationDocPublicId: null,
      status: ORGANIZATION_STATUSES.PENDING,
      async save() {
        return this;
      },
      toJSON() {
        return { ...this };
      },
    },
  ];

  const deletedAssets = [];
  let uploadCounter = 0;

  const mockUploadBuffer = async (_buffer, { folder }) => {
    uploadCounter += 1;
    return {
      url: `https://res.cloudinary.com/demo/raw/upload/${folder}/file-${uploadCounter}.pdf`,
      publicId: `${folder}/file-${uploadCounter}`,
    };
  };

  const mockDeleteAsset = async (publicId, resourceType) => {
    deletedAssets.push({ publicId, resourceType });
  };

  const StudentProfileModel = {
    findOne({ user }) {
      const found = profiles.find((p) => p.user === String(user)) || null;
      return {
        select() {
          return Promise.resolve(found);
        },
        then(resolve, reject) {
          return Promise.resolve(found).then(resolve, reject);
        },
      };
    },
    async create(data) {
      const rec = {
        _id: `prof-${profiles.length + 1}`,
        ...data,
        async save() {
          return this;
        },
        toJSON() {
          return { ...this };
        },
      };
      profiles.push(rec);
      return rec;
    },
  };

  const OrganizationModel = {
    findOne({ user }) {
      const found = orgs.find((o) => o.user === String(user)) || null;
      return {
        select() {
          return Promise.resolve(found);
        },
        then(resolve, reject) {
          return Promise.resolve(found).then(resolve, reject);
        },
      };
    },
  };

  const studentService = createStudentService({
    StudentProfileModel,
    uploadBuffer: mockUploadBuffer,
    deleteAsset: mockDeleteAsset,
  });
  const orgService = createOrganizationService({
    OrganizationModel,
    uploadBuffer: mockUploadBuffer,
    deleteAsset: mockDeleteAsset,
  });

  const authenticate = (req, _res, next) => {
    const role = req.headers['x-test-role'];
    const id = req.headers['x-test-user'];
    if (!role || !id) {
      return resUnauthorized(next);
    }
    req.user = { _id: id, id, role };
    return next();
  };

  function resUnauthorized(next) {
    const err = new Error('Authentication required');
    err.statusCode = HTTP_STATUS.UNAUTHORIZED;
    return next(err);
  }

  const app = express();
  app.use(cookieParser());
  app.use('/api/v1/student', createStudentRouter(createStudentController(studentService), { authenticate }));
  app.use(
    '/api/v1/organization',
    createOrganizationRouter(createOrganizationController(orgService), { authenticate })
  );
  app.use(notFoundHandler);
  app.use(errorHandler);

  return { app, profiles, orgs, deletedAssets };
}

test('Cloudinary: throws 503 when credentials are missing', async () => {
  await assert.rejects(
    () => uploadBufferToCloudinary(PDF_BYTES, { folder: 'shadenza/resumes' }, {}),
    (err) => err.statusCode === HTTP_STATUS.SERVICE_UNAVAILABLE
  );
});

test('Cloudinary Upload: student uploads PDF resume, replaces old asset, and hides resumePublicId', async () => {
  const { app, profiles, deletedAssets } = buildUploadTestApp();

  const firstRes = await request(app)
    .post('/api/v1/student/profile/resume')
    .set('x-test-role', ROLES.STUDENT)
    .set('x-test-user', 'student-1')
    .attach('resume', PDF_BYTES, { filename: 'resume.pdf', contentType: 'application/pdf' });

  assert.equal(firstRes.statusCode, HTTP_STATUS.OK);
  assert.match(firstRes.body.data.profile.resumeUrl, /^https:\/\/res\.cloudinary\.com\//);
  assert.equal('resumePublicId' in firstRes.body.data.profile, false);
  assert.equal(profiles[0].resumePublicId, 'SHADENZA/resumes/file-1');

  const secondRes = await request(app)
    .post('/api/v1/student/profile/resume')
    .set('x-test-role', ROLES.STUDENT)
    .set('x-test-user', 'student-1')
    .attach('resume', PDF_BYTES, { filename: 'resume-v2.pdf', contentType: 'application/pdf' });

  assert.equal(secondRes.statusCode, HTTP_STATUS.OK);
  assert.equal(deletedAssets.length, 1);
  assert.equal(deletedAssets[0].publicId, 'SHADENZA/resumes/file-1');
});

test('Cloudinary Upload: rejects invalid MIME, spoofed PDF magic bytes, missing file, and wrong role', async () => {
  const { app } = buildUploadTestApp();

  const unauthRes = await request(app)
    .post('/api/v1/student/profile/resume')
    .attach('resume', PDF_BYTES, { filename: 'resume.pdf', contentType: 'application/pdf' });
  assert.equal(unauthRes.statusCode, HTTP_STATUS.UNAUTHORIZED);

  const wrongRoleRes = await request(app)
    .post('/api/v1/student/profile/resume')
    .set('x-test-role', ROLES.ORGANIZATION)
    .set('x-test-user', 'org-user-1')
    .attach('resume', PDF_BYTES, { filename: 'resume.pdf', contentType: 'application/pdf' });
  assert.equal(wrongRoleRes.statusCode, HTTP_STATUS.FORBIDDEN);

  const missingFileRes = await request(app)
    .post('/api/v1/student/profile/resume')
    .set('x-test-role', ROLES.STUDENT)
    .set('x-test-user', 'student-1');
  assert.equal(missingFileRes.statusCode, HTTP_STATUS.BAD_REQUEST);

  const invalidMimeRes = await request(app)
    .post('/api/v1/student/profile/resume')
    .set('x-test-role', ROLES.STUDENT)
    .set('x-test-user', 'student-1')
    .attach('resume', PNG_BYTES, { filename: 'photo.png', contentType: 'image/png' });
  assert.equal(invalidMimeRes.statusCode, HTTP_STATUS.BAD_REQUEST);

  const spoofedPdfRes = await request(app)
    .post('/api/v1/student/profile/resume')
    .set('x-test-role', ROLES.STUDENT)
    .set('x-test-user', 'student-1')
    .attach('resume', Buffer.from('NOT_A_REAL_PDF_FILE'), {
      filename: 'fake.pdf',
      contentType: 'application/pdf',
    });
  assert.equal(spoofedPdfRes.statusCode, HTTP_STATUS.BAD_REQUEST);
});

test('Cloudinary Upload: organization uploads verification document and logo safely', async () => {
  const { app, orgs } = buildUploadTestApp();

  const docRes = await request(app)
    .post('/api/v1/organization/profile/verification-doc')
    .set('x-test-role', ROLES.ORGANIZATION)
    .set('x-test-user', 'org-user-1')
    .attach('document', PNG_BYTES, { filename: 'certificate.png', contentType: 'image/png' });

  assert.equal(docRes.statusCode, HTTP_STATUS.OK);
  assert.match(docRes.body.data.organization.verificationDocUrl, /^https:\/\/res\.cloudinary\.com\//);
  assert.equal('verificationDocPublicId' in docRes.body.data.organization, false);
  assert.equal(orgs[0].verificationDocPublicId, 'SHADENZA/org-docs/file-1');

  const logoRes = await request(app)
    .post('/api/v1/organization/profile/logo')
    .set('x-test-role', ROLES.ORGANIZATION)
    .set('x-test-user', 'org-user-1')
    .attach('logo', PNG_BYTES, { filename: 'logo.png', contentType: 'image/png' });

  assert.equal(logoRes.statusCode, HTTP_STATUS.OK);
  assert.match(logoRes.body.data.organization.logoUrl, /^https:\/\/res\.cloudinary\.com\//);
});
