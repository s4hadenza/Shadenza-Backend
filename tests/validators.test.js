import assert from 'node:assert/strict';
import test from 'node:test';

import { APPLICATION_STATUS } from '../src/constants/applicationStatus.js';
import { INTERNSHIP_STATUS } from '../src/constants/internshipStatus.js';
import { ORGANIZATION_STATUS } from '../src/constants/organizationStatus.js';
import { ROLES } from '../src/constants/roles.js';
import { validate } from '../src/middlewares/validate.middleware.js';
import { WORK_MODES } from '../src/models/Internship.js';
import { REPORT_STATUSES, REPORT_TARGET_TYPES } from '../src/models/Report.js';
import { ACCOUNT_STATUSES } from '../src/models/User.js';

import {
  changePasswordSchema,
  forgotPasswordSchema,
  googleAuthSchema,
  loginSchema,
  refreshTokenSchema,
  registerOrganizationSchema,
  registerSchema,
  registerStudentSchema,
  resendOtpSchema,
  resetPasswordSchema,
  verifyEmailSchema,
} from '../src/validators/auth.validator.js';
import {
  listSavedInternshipsSchema,
  savedInternshipParamSchema,
  updateStudentProfileSchema,
} from '../src/validators/student.validator.js';
import {
  organizationIdParamSchema,
  updateOrganizationProfileSchema,
} from '../src/validators/organization.validator.js';
import {
  createInternshipSchema,
  internshipIdParamSchema,
  listInternshipsSchema,
  listMyInternshipsSchema,
  updateInternshipSchema,
  updateInternshipStatusSchema,
} from '../src/validators/internship.validator.js';
import {
  createApplicationSchema,
  listInternshipApplicationsSchema,
  listMyApplicationsSchema,
  updateApplicationStatusSchema,
} from '../src/validators/application.validator.js';
import {
  listAdminInternshipsSchema,
  listAdminOrganizationsSchema,
  listAdminReportsSchema,
  listAdminUsersSchema,
  listAuditLogsSchema,
  moderateInternshipSchema,
  resolveReportSchema,
  reviewOrganizationSchema,
  toggleUserBlockSchema,
  updatePlatformSettingsSchema,
} from '../src/validators/admin.validator.js';
import {
  createReportSchema,
  updateReportStatusSchema,
} from '../src/validators/report.validator.js';

const VALID_ID = '507f1f77bcf86cd799439011';
const INVALID_ID = 'not-an-object-id';
const FUTURE_DATE = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
const PAST_DATE = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

function expectValid(schema, input) {
  const result = schema.safeParse(input);
  assert.equal(result.success, true, result.error ? JSON.stringify(result.error.issues) : '');
  return result.data;
}

function expectInvalid(schema, input) {
  const result = schema.safeParse(input);
  assert.equal(result.success, false, 'Expected validation to fail, but it succeeded');
  return result.error;
}

test('auth.validator: accepts valid student, organization, login, OTP, and password reset payloads', () => {
  const studentData = expectValid(registerStudentSchema, {
    body: {
      fullName: '  Alice Student  ',
      email: 'ALICE@Example.com ',
      password: 'Password123',
    },
  });
  assert.equal(studentData.body.fullName, 'Alice Student');
  assert.equal(studentData.body.email, 'alice@example.com');

  expectValid(registerOrganizationSchema, {
    body: {
      fullName: 'Bob Org',
      email: 'bob@acme.io',
      password: 'Password123',
      organizationName: 'Acme Corp',
      website: 'https://acme.io',
      contactPhone: '+1 (555) 123-4567',
    },
  });

  expectValid(registerSchema, {
    body: {
      fullName: 'Bob Org',
      email: 'bob@acme.io',
      password: 'Password123',
      role: ROLES.ORGANIZATION,
      organizationName: 'Acme Corp',
    },
  });

  expectValid(loginSchema, {
    body: { email: 'alice@example.com', password: 'any-password' },
  });
  expectValid(googleAuthSchema, {
    body: { idToken: 'google-id-token-123', role: ROLES.STUDENT },
  });
  expectValid(googleAuthSchema, {
    body: { accessToken: 'google-access-token-123', role: ROLES.STUDENT },
  });
  expectValid(verifyEmailSchema, {
    body: { email: 'alice@example.com', otp: '123456' },
  });
  expectValid(resendOtpSchema, { body: { email: 'alice@example.com' } });
  expectValid(forgotPasswordSchema, { body: { email: 'alice@example.com' } });
  expectValid(resetPasswordSchema, {
    body: { email: 'alice@example.com', otp: '654321', newPassword: 'NewPassword1' },
  });
  expectValid(resetPasswordSchema, {
    body: { token: 'reset-token-abc', newPassword: 'NewPassword1' },
  });
  expectValid(refreshTokenSchema, { body: {} });
  expectValid(changePasswordSchema, {
    body: { currentPassword: 'OldPassword1', newPassword: 'NewPassword1' },
  });
});

test('auth.validator: rejects admin signup, protected fields, weak passwords, and invalid OTPs', () => {
  expectInvalid(registerStudentSchema, {
    body: {
      fullName: 'Mallory',
      email: 'mallory@example.com',
      password: 'Password123',
      role: ROLES.ADMIN,
    },
  });
  expectInvalid(registerSchema, {
    body: {
      fullName: 'Mallory',
      email: 'mallory@example.com',
      password: 'Password123',
      role: ROLES.ADMIN,
    },
  });
  expectInvalid(googleAuthSchema, {
    body: { idToken: 'token', role: ROLES.ADMIN },
  });
  expectInvalid(googleAuthSchema, {
    body: { role: ROLES.STUDENT },
  });
  expectInvalid(registerStudentSchema, {
    body: {
      fullName: 'Mallory',
      email: 'mallory@example.com',
      password: 'Password123',
      passwordHash: '$2b$10$hash',
      isEmailVerified: true,
    },
  });
  expectInvalid(registerStudentSchema, {
    body: {
      fullName: 'Alice',
      email: 'alice@example.com',
      password: 'weak',
    },
  });
  expectInvalid(verifyEmailSchema, {
    body: { email: 'alice@example.com', otp: '12345' },
  });
  expectInvalid(verifyEmailSchema, {
    body: { email: 'alice@example.com', otp: '12ab56' },
  });
  expectInvalid(resetPasswordSchema, {
    body: { newPassword: 'NewPassword1' },
  });
});

test('student.validator: validates profile updates, URLs, phones, pagination, and rejects protected fields', () => {
  const updated = expectValid(updateStudentProfileSchema, {
    body: {
      headline: 'CS Undergraduate',
      graduationYear: 2027,
      skills: ['JavaScript', 'Node.js'],
      resumeUrl: 'https://cdn.example.com/resume.pdf',
      portfolioUrl: '',
      phone: '+1 555 234 5678',
    },
  });
  assert.equal(updated.body.portfolioUrl, null);

  expectValid(listSavedInternshipsSchema, { query: { page: '2', limit: '20' } });
  expectValid(savedInternshipParamSchema, { params: { internshipId: VALID_ID } });

  expectInvalid(updateStudentProfileSchema, { body: {} });
  expectInvalid(updateStudentProfileSchema, {
    body: { resumeUrl: 'ftp://example.com/resume.pdf' },
  });
  expectInvalid(updateStudentProfileSchema, {
    body: { phone: 'abc' },
  });
  expectInvalid(updateStudentProfileSchema, {
    body: { headline: 'Valid', resumePublicId: 'secret-public-id' },
  });
  expectInvalid(updateStudentProfileSchema, {
    body: { headline: 'Valid', user: VALID_ID },
  });
  expectInvalid(savedInternshipParamSchema, { params: { internshipId: INVALID_ID } });
  expectInvalid(listSavedInternshipsSchema, { query: { page: '0', limit: '100' } });
});

test('organization.validator: validates profile updates and rejects protected fields', () => {
  expectValid(updateOrganizationProfileSchema, {
    body: {
      organizationName: 'Acme Labs',
      website: 'https://acme.example.com',
      logoUrl: 'https://cdn.example.com/logo.png',
      contactEmail: 'HR@Acme.com',
      contactPhone: '+44 20 7946 0958',
    },
  });
  expectValid(organizationIdParamSchema, { params: { id: VALID_ID } });

  expectInvalid(updateOrganizationProfileSchema, { body: {} });
  expectInvalid(updateOrganizationProfileSchema, {
    body: { organizationName: 'Acme', status: ORGANIZATION_STATUS.APPROVED },
  });
  expectInvalid(updateOrganizationProfileSchema, {
    body: { organizationName: 'Acme', slug: 'acme-labs' },
  });
  expectInvalid(updateOrganizationProfileSchema, {
    body: { contactEmail: 'not-an-email' },
  });
  expectInvalid(organizationIdParamSchema, { params: { id: INVALID_ID } });
});

test('internship.validator: validates create, update, status, filters, and rejects protected/invalid fields', () => {
  const created = expectValid(createInternshipSchema, {
    body: {
      title: 'Backend Engineering Intern',
      description: 'Build scalable APIs with Node.js and MongoDB.',
      category: 'Software Engineering',
      workMode: WORK_MODES.REMOTE,
      durationMonths: 3,
      stipend: { isPaid: true, amount: 1500, currency: 'usd' },
      openings: 2,
      applicationDeadline: FUTURE_DATE,
      status: INTERNSHIP_STATUS.PENDING_REVIEW,
    },
  });
  assert.equal(created.body.stipend.currency, 'USD');

  const queryData = expectValid(listInternshipsSchema, {
    query: { page: '1', limit: '10', isPaid: 'true', workMode: WORK_MODES.HYBRID },
  });
  assert.equal(queryData.query.isPaid, true);

  expectValid(listMyInternshipsSchema, {
    query: { status: INTERNSHIP_STATUS.DRAFT },
  });
  expectValid(internshipIdParamSchema, { params: { id: VALID_ID } });
  expectValid(updateInternshipSchema, {
    params: { id: VALID_ID },
    body: { openings: 5, status: INTERNSHIP_STATUS.PAUSED },
  });
  expectValid(updateInternshipStatusSchema, {
    params: { id: VALID_ID },
    body: { status: INTERNSHIP_STATUS.CLOSED },
  });

  expectInvalid(createInternshipSchema, {
    body: {
      title: 'Backend Intern',
      description: 'Build scalable APIs with Node.js and MongoDB.',
      category: 'Engineering',
      workMode: WORK_MODES.REMOTE,
      durationMonths: 3,
      applicationDeadline: PAST_DATE,
    },
  });
  expectValid(createInternshipSchema, {
    body: {
      title: 'Backend Intern',
      description: 'Build scalable APIs with Node.js and MongoDB.',
      category: 'Engineering',
      workMode: WORK_MODES.REMOTE,
      durationMonths: 3,
      applicationDeadline: FUTURE_DATE,
      status: INTERNSHIP_STATUS.PUBLISHED,
    },
  });
  expectInvalid(createInternshipSchema, {
    body: {
      title: 'Backend Intern',
      description: 'Build scalable APIs with Node.js and MongoDB.',
      category: 'Engineering',
      workMode: WORK_MODES.REMOTE,
      durationMonths: 3,
      applicationDeadline: FUTURE_DATE,
      status: INTERNSHIP_STATUS.REJECTED,
    },
  });
  expectInvalid(createInternshipSchema, {
    body: {
      title: 'Backend Intern',
      description: 'Build scalable APIs with Node.js and MongoDB.',
      category: 'Engineering',
      workMode: WORK_MODES.REMOTE,
      durationMonths: 3,
      applicationDeadline: FUTURE_DATE,
      organization: VALID_ID,
    },
  });
  expectInvalid(updateInternshipSchema, {
    params: { id: VALID_ID },
    body: {},
  });
});

test('application.validator: validates submission, listing, status update, and rejects protected fields', () => {
  expectValid(createApplicationSchema, {
    params: { internshipId: VALID_ID },
    body: {
      coverNote: 'I am excited to apply.',
      resumeUrl: 'https://cdn.example.com/cv.pdf',
    },
  });
  expectValid(listMyApplicationsSchema, {
    query: { page: '1', limit: '10', status: APPLICATION_STATUS.APPLIED },
  });
  expectValid(listInternshipApplicationsSchema, {
    params: { internshipId: VALID_ID },
    query: { status: APPLICATION_STATUS.SHORTLISTED },
  });
  expectValid(updateApplicationStatusSchema, {
    params: { applicationId: VALID_ID },
    body: { status: APPLICATION_STATUS.SELECTED },
  });

  expectInvalid(createApplicationSchema, {
    params: { internshipId: INVALID_ID },
    body: { resumeUrl: 'https://cdn.example.com/cv.pdf' },
  });
  expectInvalid(createApplicationSchema, {
    params: { internshipId: VALID_ID },
    body: {
      resumeUrl: 'https://cdn.example.com/cv.pdf',
      status: APPLICATION_STATUS.SELECTED,
    },
  });
  expectInvalid(updateApplicationStatusSchema, {
    params: { applicationId: VALID_ID },
    body: { status: APPLICATION_STATUS.APPLIED },
  });
});

test('admin.validator: validates moderation, user blocking, settings, audit logs, and rejectionReason rules', () => {
  expectValid(listAdminUsersSchema, {
    query: { accountStatus: ACCOUNT_STATUSES.ACTIVE, isEmailVerified: 'true' },
  });
  expectValid(toggleUserBlockSchema, {
    params: { userId: VALID_ID },
    body: { accountStatus: ACCOUNT_STATUSES.BLOCKED, reason: 'Policy violation' },
  });
  expectValid(listAdminOrganizationsSchema, {
    query: { status: ORGANIZATION_STATUS.PENDING },
  });
  expectValid(reviewOrganizationSchema, {
    params: { orgId: VALID_ID },
    body: { status: ORGANIZATION_STATUS.APPROVED },
  });
  expectValid(reviewOrganizationSchema, {
    params: { orgId: VALID_ID },
    body: { status: ORGANIZATION_STATUS.REJECTED, rejectionReason: 'Invalid registration docs' },
  });
  expectValid(listAdminInternshipsSchema, {
    query: { status: INTERNSHIP_STATUS.PENDING_REVIEW },
  });
  expectValid(moderateInternshipSchema, {
    params: { internshipId: VALID_ID },
    body: { status: INTERNSHIP_STATUS.PUBLISHED },
  });
  expectValid(listAdminReportsSchema, {
    query: { status: REPORT_STATUSES.OPEN, targetType: REPORT_TARGET_TYPES.INTERNSHIP },
  });
  expectValid(resolveReportSchema, {
    params: { reportId: VALID_ID },
    body: { status: REPORT_STATUSES.RESOLVED, resolutionNote: 'Removed listing' },
  });
  expectValid(updatePlatformSettingsSchema, {
    body: { key: 'maintenance_mode', value: false, isPublic: true },
  });
  expectValid(listAuditLogsSchema, {
    query: { adminId: VALID_ID, action: 'ORG_APPROVED' },
  });

  expectInvalid(reviewOrganizationSchema, {
    params: { orgId: VALID_ID },
    body: { status: ORGANIZATION_STATUS.REJECTED },
  });
  expectInvalid(moderateInternshipSchema, {
    params: { internshipId: VALID_ID },
    body: { status: INTERNSHIP_STATUS.REJECTED },
  });
  expectInvalid(toggleUserBlockSchema, {
    params: { userId: INVALID_ID },
    body: { accountStatus: ACCOUNT_STATUSES.BLOCKED },
  });
  expectInvalid(updatePlatformSettingsSchema, {
    body: { key: 'maintenance_mode', value: false, updatedBy: VALID_ID },
  });
});

test('report.validator: validates report creation and status updates, rejects unauthorized fields', () => {
  expectValid(createReportSchema, {
    body: {
      targetType: REPORT_TARGET_TYPES.ORGANIZATION,
      targetId: VALID_ID,
      reason: 'Misleading company information',
      description: 'Details about the issue.',
    },
  });
  expectValid(updateReportStatusSchema, {
    params: { reportId: VALID_ID },
    body: { status: REPORT_STATUSES.DISMISSED, resolutionNote: 'No violation found' },
  });

  expectInvalid(createReportSchema, {
    body: {
      targetType: 'user',
      targetId: VALID_ID,
      reason: 'Invalid target type',
    },
  });
  expectInvalid(createReportSchema, {
    body: {
      targetType: REPORT_TARGET_TYPES.INTERNSHIP,
      targetId: VALID_ID,
      reason: 'Spam',
      reporter: VALID_ID,
    },
  });
  expectInvalid(updateReportStatusSchema, {
    params: { reportId: VALID_ID },
    body: { status: REPORT_STATUSES.OPEN },
  });
});

test('validate middleware integrates with Zod schemas for valid and invalid requests', () => {
  const middleware = validate(createReportSchema);
  const req = {
    body: {
      targetType: REPORT_TARGET_TYPES.INTERNSHIP,
      targetId: VALID_ID,
      reason: '  Spam listing  ',
    },
    query: {},
    params: {},
  };
  let nextErr = null;
  middleware(req, {}, (err) => {
    nextErr = err ?? null;
  });
  assert.equal(nextErr, null);
  assert.equal(req.body.reason, 'Spam listing');
  assert.equal(req.body.description, '');

  const badReq = {
    body: { targetType: REPORT_TARGET_TYPES.INTERNSHIP, targetId: INVALID_ID, reason: 'No' },
    query: {},
    params: {},
  };
  middleware(badReq, {}, (err) => {
    nextErr = err ?? null;
  });
  assert.ok(nextErr);
  assert.equal(nextErr.statusCode, 400);
  assert.equal(nextErr.message, 'Validation failed');
  assert.ok(Array.isArray(nextErr.errors) && nextErr.errors.length > 0);
});
