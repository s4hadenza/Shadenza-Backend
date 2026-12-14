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
import { createApplicationController } from '../src/controllers/application.controller.js';
import { createNotificationController } from '../src/controllers/notification.controller.js';
import { createReportController } from '../src/controllers/report.controller.js';
import { createAuthenticateMiddleware } from '../src/middlewares/auth.middleware.js';
import { errorHandler } from '../src/middlewares/error.middleware.js';
import { createRequireAdmin, createRequireApprovedOrganization } from '../src/middlewares/role.middleware.js';
import { sanitizeRequest } from '../src/middlewares/sanitize.middleware.js';
import { NOTIFICATION_TYPES } from '../src/models/Notification.js';
import { ORGANIZATION_STATUSES } from '../src/models/Organization.js';
import { REPORT_STATUSES, REPORT_TARGET_TYPES } from '../src/models/Report.js';
import { STUDENT_APPROVAL_STATUS } from '../src/models/StudentProfile.js';
import { ACCOUNT_STATUSES, AUTH_PROVIDERS } from '../src/models/User.js';
import { createAdminRouter } from '../src/routes/v1/admin.routes.js';
import { createApplicationRouter } from '../src/routes/v1/application.routes.js';
import { createNotificationRouter } from '../src/routes/v1/notification.routes.js';
import { createReportRouter } from '../src/routes/v1/report.routes.js';
import { createAdminService } from '../src/services/admin.service.js';
import { createApplicationService } from '../src/services/application.service.js';
import { createNotificationService } from '../src/services/notification.service.js';
import { createReportService } from '../src/services/report.service.js';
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
    const val = key.includes('.')
      ? key.split('.').reduce((acc, part) => (acc ? acc[part] : undefined), doc)
      : doc[key];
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

function createPhase84Store() {
  const users = [];
  const studentProfiles = [];
  const organizations = [];
  const internships = [];
  const applications = [];
  const reports = [];
  const notifications = [];
  const platformSettings = [];
  const auditLogs = [];

  function wrapDoc(collection, doc, secretFields = []) {
    return {
      ...doc,
      async save() {
        const idx = collection.findIndex((x) => x._id === this._id);
        if (idx >= 0) {
          const updated = this.toObject();
          if (updated.reporter && typeof updated.reporter === 'object' && updated.reporter._id) {
            updated.reporter = updated.reporter._id;
          }
          if (updated.organization && typeof updated.organization === 'object' && updated.organization._id) {
            updated.organization = updated.organization._id;
          }
          if (updated.createdBy && typeof updated.createdBy === 'object' && updated.createdBy._id) {
            updated.createdBy = updated.createdBy._id;
          }
          if (updated.student && typeof updated.student === 'object' && updated.student._id) {
            updated.student = updated.student._id;
          }
          if (updated.internship && typeof updated.internship === 'object' && updated.internship._id) {
            updated.internship = updated.internship._id;
          }
          if (updated.user && typeof updated.user === 'object' && updated.user._id) {
            updated.user = updated.user._id;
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
        const c = this.toObject();
        for (const f of secretFields) delete c[f];
        return c;
      },
    };
  }

  function singleQuery(collection, found, secretFields = []) {
    let doc = found ? wrapDoc(collection, found, secretFields) : null;
    const q = {
      populate(field) {
        if (doc) {
          if (field === 'reporter' || field === 'user' || field === 'student' || field === 'createdBy' || field === 'admin') {
            const u = users.find((x) => x._id === String(doc[field]));
            if (u) doc[field] = { _id: u._id, fullName: u.fullName, email: u.email, accountStatus: u.accountStatus, isEmailVerified: u.isEmailVerified };
          } else if (field === 'organization') {
            const o = organizations.find((x) => x._id === String(doc.organization));
            if (o) doc.organization = { ...o };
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

  function listQuery(collection, filter, secretFields = []) {
    let items = collection.filter((x) => matchesFilter(x, filter)).map((x) => wrapDoc(collection, x, secretFields));
    let sortSpec = { createdAt: -1 };
    let skipN = 0;
    let limitN = items.length || 50;
    const q = {
      populate(field) {
        items = items.map((doc) => {
          if (field === 'reporter' || field === 'admin' || field === 'user' || field === 'student') {
            const u = users.find((x) => x._id === String(doc[field]));
            if (u) doc[field] = { _id: u._id, fullName: u.fullName, email: u.email };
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
      return singleQuery(users, users.find((u) => u._id === String(id)) || null, ['passwordHash']);
    },
    addSeedUser(data) {
      const rec = {
        _id: nextId(),
        authProvider: AUTH_PROVIDERS.LOCAL,
        isEmailVerified: true,
        accountStatus: ACCOUNT_STATUSES.ACTIVE,
        passwordHash: 'secret-pw-hash',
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
      const rec = { _id: nextId(), status: STUDENT_APPROVAL_STATUS.APPROVED, ...data };
      studentProfiles.push(rec);
      return rec;
    },
  };

  const OrganizationModel = {
    async findOne({ user }) {
      return organizations.find((o) => o.user === String(user)) || null;
    },
    findById(id) {
      return singleQuery(organizations, organizations.find((o) => o._id === String(id)) || null);
    },
    addSeedOrg(data) {
      const rec = { _id: nextId(), status: ORGANIZATION_STATUSES.PENDING, createdAt: new Date(), ...data };
      organizations.push(rec);
      return rec;
    },
  };

  const InternshipModel = {
    findById(id) {
      return singleQuery(internships, internships.find((i) => i._id === String(id)) || null);
    },
    addSeedInternship(data) {
      const rec = {
        _id: nextId(),
        status: INTERNSHIP_STATUS.PENDING_REVIEW,
        applicationDeadline: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        createdAt: new Date(),
        ...data,
      };
      internships.push(rec);
      return rec;
    },
  };

  const ApplicationModel = {
    findById(id) {
      return singleQuery(applications, applications.find((a) => a._id === String(id)) || null);
    },
    addSeedApplication(data) {
      const rec = { _id: nextId(), status: APPLICATION_STATUS.APPLIED, createdAt: new Date(), ...data };
      applications.push(rec);
      return rec;
    },
  };

  const ReportModel = {
    find(filter) {
      return listQuery(reports, filter);
    },
    findOne(filter) {
      return singleQuery(reports, reports.find((r) => matchesFilter(r, filter)) || null);
    },
    findById(id) {
      return singleQuery(reports, reports.find((r) => r._id === String(id)) || null);
    },
    async countDocuments(filter) {
      return reports.filter((r) => matchesFilter(r, filter)).length;
    },
    async create(data) {
      const rec = {
        _id: nextId(),
        status: REPORT_STATUSES.OPEN,
        resolvedBy: null,
        resolvedAt: null,
        resolutionNote: null,
        createdAt: new Date(),
        ...data,
      };
      reports.push(rec);
      return wrapDoc(reports, rec);
    },
  };

  const NotificationModel = {
    find(filter) {
      return listQuery(notifications, filter);
    },
    async findOne(filter) {
      return notifications.find((n) => matchesFilter(n, filter)) || null;
    },
    findById(id) {
      return singleQuery(notifications, notifications.find((n) => n._id === String(id)) || null);
    },
    async countDocuments(filter) {
      return notifications.filter((n) => matchesFilter(n, filter)).length;
    },
    async create(data) {
      const rec = {
        _id: nextId(),
        isRead: false,
        readAt: null,
        metadata: {},
        createdAt: new Date(),
        ...data,
      };
      notifications.push(rec);
      return wrapDoc(notifications, rec);
    },
    async updateMany(filter, update) {
      for (const n of notifications) {
        if (matchesFilter(n, filter)) {
          Object.assign(n, update.$set);
        }
      }
      return { modifiedCount: 1 };
    },
  };

  const PlatformSettingModel = {
    findOne({ key }) {
      const found = platformSettings.find((s) => s.key === key) || null;
      return singleQuery(platformSettings, found);
    },
    async create(data) {
      const rec = { _id: nextId(), updatedAt: new Date(), ...data };
      platformSettings.push(rec);
      return wrapDoc(platformSettings, rec);
    },
  };

  const AuditLogModel = {
    find(filter) {
      return listQuery(auditLogs, filter, ['ipAddress']);
    },
    async countDocuments(filter) {
      return auditLogs.filter((l) => matchesFilter(l, filter)).length;
    },
    async create(data) {
      const rec = { _id: nextId(), ipAddress: '127.0.0.1', createdAt: new Date(), ...data };
      auditLogs.push(rec);
      return wrapDoc(auditLogs, rec, ['ipAddress']);
    },
  };

  return {
    users,
    organizations,
    internships,
    applications,
    reports,
    notifications,
    platformSettings,
    auditLogs,
    UserModel,
    StudentProfileModel,
    OrganizationModel,
    InternshipModel,
    ApplicationModel,
    ReportModel,
    NotificationModel,
    PlatformSettingModel,
    AuditLogModel,
  };
}

function buildPhase84App() {
  const store = createPhase84Store();
  const authenticate = createAuthenticateMiddleware({
    findUserById: (id) => store.UserModel.findById(id),
    getEnvConfig: () => testEnv,
  });
  const requireAdmin = createRequireAdmin({ getEnvConfig: () => testEnv });
  const requireApprovedOrganization = createRequireApprovedOrganization({
    findOrganizationByUser: (userId) => store.OrganizationModel.findOne({ user: userId }),
  });

  const notificationService = createNotificationService({
    NotificationModel: store.NotificationModel,
  });
  const notificationController = createNotificationController(notificationService);

  const adminService = createAdminService({
    UserModel: store.UserModel,
    StudentProfileModel: store.StudentProfileModel,
    OrganizationModel: store.OrganizationModel,
    InternshipModel: store.InternshipModel,
    ApplicationModel: store.ApplicationModel,
    AuditLogModel: store.AuditLogModel,
    ReportModel: store.ReportModel,
    PlatformSettingModel: store.PlatformSettingModel,
    notificationService,
  });
  const adminRouter = createAdminRouter(createAdminController(adminService), {
    authenticate,
    requireAdmin,
    notificationController,
  });

  const reportService = createReportService({
    ReportModel: store.ReportModel,
    InternshipModel: store.InternshipModel,
    OrganizationModel: store.OrganizationModel,
  });
  const reportRouter = createReportRouter(createReportController(reportService), {
    authenticate,
    rateLimiter: (_r, _s, n) => n(),
  });

  const notificationRouter = createNotificationRouter(notificationController, { authenticate });

  const applicationService = createApplicationService({
    ApplicationModel: store.ApplicationModel,
    InternshipModel: store.InternshipModel,
    StudentProfileModel: store.StudentProfileModel,
    OrganizationModel: store.OrganizationModel,
    notificationService,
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
  app.use('/api/v1/reports', reportRouter);
  app.use('/api/v1/notifications', notificationRouter);
  app.use('/api/v1/applications', applicationRouter);
  app.use(errorHandler);

  return { app, store, notificationService };
}

function cookieFor(user) {
  const token = generateAccessToken({ sub: user._id, role: user.role }, testEnv);
  return `${ACCESS_COOKIE_NAME}=${token}`;
}

test('Phase 8.4 Reports, Notifications, Platform Settings & Audit Logs', async () => {
  const { app, store, notificationService } = buildPhase84App();

  const admin = store.UserModel.addSeedUser({
    fullName: 'Platform Admin',
    email: 'admin@shadenza.test',
    role: ROLES.ADMIN,
  });
  const student1 = store.UserModel.addSeedUser({
    fullName: 'Student One',
    email: 'stu1@shadenza.test',
    role: ROLES.STUDENT,
  });
  const student2 = store.UserModel.addSeedUser({
    fullName: 'Student Two',
    email: 'stu2@shadenza.test',
    role: ROLES.STUDENT,
  });
  store.StudentProfileModel.addSeedProfile({ user: student1._id });

  const orgOwner = store.UserModel.addSeedUser({
    fullName: 'Org Owner',
    email: 'org@shadenza.test',
    role: ROLES.ORGANIZATION,
  });
  const org = store.OrganizationModel.addSeedOrg({
    user: orgOwner._id,
    organizationName: 'NovaTech',
    slug: 'novatech',
    status: ORGANIZATION_STATUSES.PENDING,
  });
  const internship = store.InternshipModel.addSeedInternship({
    organization: org._id,
    createdBy: orgOwner._id,
    title: 'Node.js Intern',
    slug: 'node-intern',
    status: INTERNSHIP_STATUS.PENDING_REVIEW,
  });

  const adminCookie = cookieFor(admin);
  const stu1Cookie = cookieFor(student1);
  const stu2Cookie = cookieFor(student2);
  const orgCookie = cookieFor(orgOwner);

  // 1. Admin-only access enforced on reports, settings, audit-logs, admin notifications
  assert.equal((await request(app).get('/api/v1/admin/reports')).statusCode, HTTP_STATUS.UNAUTHORIZED);
  assert.equal(
    (await request(app).get('/api/v1/admin/reports').set('Cookie', stu1Cookie)).statusCode,
    HTTP_STATUS.FORBIDDEN
  );
  assert.equal(
    (await request(app).patch('/api/v1/admin/settings').set('Cookie', orgCookie).send({ studentRegistrationOpen: false })).statusCode,
    HTTP_STATUS.FORBIDDEN
  );
  assert.equal(
    (await request(app).get('/api/v1/admin/audit-logs').set('Cookie', stu1Cookie)).statusCode,
    HTTP_STATUS.FORBIDDEN
  );

  // 2. Notification generation on org approval, internship publish, and application status change
  await request(app)
    .patch(`/api/v1/admin/organizations/${org._id}/status`)
    .set('Cookie', adminCookie)
    .send({ status: ORGANIZATION_STATUSES.APPROVED });

  await request(app)
    .patch(`/api/v1/admin/internships/${internship._id}/status`)
    .set('Cookie', adminCookie)
    .send({ status: INTERNSHIP_STATUS.PUBLISHED });

  const application = store.ApplicationModel.addSeedApplication({
    internship: internship._id,
    student: student1._id,
    organization: org._id,
    resumeUrl: 'https://cdn.ex.com/cv.pdf',
  });
  await request(app)
    .patch(`/api/v1/applications/organization/${application._id}/status`)
    .set('Cookie', orgCookie)
    .send({ status: APPLICATION_STATUS.SHORTLISTED });

  // Deduplication check: same dedupeKey does not create duplicate notification
  await notificationService.createNotification({
    user: student1._id,
    type: NOTIFICATION_TYPES.APPLICATION_STATUS,
    title: 'Duplicate',
    message: 'Should dedupe',
    dedupeKey: `app:${application._id}:${APPLICATION_STATUS.SHORTLISTED}`,
  });

  // 3. Student & Org notification listing, unread count, ownership, mark read, mark all read
  const orgNotifRes = await request(app).get('/api/v1/notifications').set('Cookie', orgCookie);
  assert.equal(orgNotifRes.statusCode, HTTP_STATUS.OK);
  assert.equal(orgNotifRes.body.data.notifications.length, 2); // org approved + internship published
  assert.equal(orgNotifRes.body.data.unreadCount, 2);

  const stuNotifRes = await request(app).get('/api/v1/notifications').set('Cookie', stu1Cookie);
  assert.equal(stuNotifRes.body.data.notifications.length, 1); // deduped!
  const stuNotifId = stuNotifRes.body.data.notifications[0].id;

  // Cross-user notification access rejected
  const crossNotifRes = await request(app)
    .patch(`/api/v1/notifications/${stuNotifId}/read`)
    .set('Cookie', stu2Cookie);
  assert.equal(crossNotifRes.statusCode, HTTP_STATUS.FORBIDDEN);

  // Mark one read & mark all read
  const markOneRes = await request(app)
    .patch(`/api/v1/notifications/${stuNotifId}/read`)
    .set('Cookie', stu1Cookie);
  assert.equal(markOneRes.statusCode, HTTP_STATUS.OK);
  assert.equal(markOneRes.body.data.notification.isRead, true);

  const unreadAfter = await request(app)
    .get('/api/v1/notifications/unread-count')
    .set('Cookie', stu1Cookie);
  assert.equal(unreadAfter.body.data.unreadCount, 0);

  const markAllOrg = await request(app)
    .patch('/api/v1/notifications/read-all')
    .set('Cookie', orgCookie);
  assert.equal(markAllOrg.statusCode, HTTP_STATUS.OK);
  assert.equal(markAllOrg.body.data.unreadCount, 0);

  // 4. Student report creation + duplicate prevention + admin moderation + notification
  const createReportRes = await request(app)
    .post('/api/v1/reports')
    .set('Cookie', stu1Cookie)
    .send({
      targetType: REPORT_TARGET_TYPES.INTERNSHIP,
      targetId: internship._id,
      reason: 'Misleading stipend info',
      description: 'Stipend mismatch.',
    });
  assert.equal(createReportRes.statusCode, HTTP_STATUS.CREATED);
  const reportId = createReportRes.body.data.report.id;

  // Duplicate active report prevented
  const dupReportRes = await request(app)
    .post('/api/v1/reports')
    .set('Cookie', stu1Cookie)
    .send({
      targetType: REPORT_TARGET_TYPES.INTERNSHIP,
      targetId: internship._id,
      reason: 'Duplicate spam',
    });
  assert.equal(dupReportRes.statusCode, HTTP_STATUS.CONFLICT);

  // Admin lists & inspects report
  const listReportsRes = await request(app)
    .get('/api/v1/admin/reports')
    .set('Cookie', adminCookie)
    .query({ status: REPORT_STATUSES.OPEN, search: 'Misleading' });
  assert.equal(listReportsRes.statusCode, HTTP_STATUS.OK);
  assert.equal(listReportsRes.body.data.reports.length, 1);

  const detailReportRes = await request(app)
    .get(`/api/v1/admin/reports/${reportId}`)
    .set('Cookie', adminCookie);
  assert.equal(detailReportRes.statusCode, HTTP_STATUS.OK);
  assert.equal(detailReportRes.body.data.report.reporter.email, 'stu1@shadenza.test');
  assert.equal(detailReportRes.body.data.report.target.title, 'Node.js Intern');

  // Admin resolves report -> sends notification to reporter + logs AuditLog; reopen also works
  const resolveReportRes = await request(app)
    .patch(`/api/v1/admin/reports/${reportId}/status`)
    .set('Cookie', adminCookie)
    .send({ status: REPORT_STATUSES.RESOLVED, resolutionNote: 'Verified and updated' });
  assert.equal(resolveReportRes.statusCode, HTTP_STATUS.OK);
  assert.equal(resolveReportRes.body.data.report.status, REPORT_STATUSES.RESOLVED);

  const stuNotifsAfterReport = await request(app)
    .get('/api/v1/notifications')
    .set('Cookie', stu1Cookie);
  assert.equal(stuNotifsAfterReport.body.data.notifications.length, 2);

  const reopenReportRes = await request(app)
    .patch(`/api/v1/admin/reports/${reportId}/status`)
    .set('Cookie', adminCookie)
    .send({ status: REPORT_STATUSES.OPEN });
  assert.equal(reopenReportRes.statusCode, HTTP_STATUS.OK);
  assert.equal(reopenReportRes.body.data.report.status, REPORT_STATUSES.OPEN);

  // 5. Platform Settings: default true, reject arbitrary keys, update false, record AuditLog
  const getSettingsRes = await request(app).get('/api/v1/admin/settings').set('Cookie', adminCookie);
  assert.equal(getSettingsRes.statusCode, HTTP_STATUS.OK);
  assert.equal(getSettingsRes.body.data.settings.studentRegistrationOpen, true);

  const arbitraryKeyRes = await request(app)
    .patch('/api/v1/admin/settings')
    .set('Cookie', adminCookie)
    .send({ arbitraryKey: true });
  assert.equal(arbitraryKeyRes.statusCode, HTTP_STATUS.BAD_REQUEST);

  const updateSettingsRes = await request(app)
    .patch('/api/v1/admin/settings')
    .set('Cookie', adminCookie)
    .send({ studentRegistrationOpen: false });
  assert.equal(updateSettingsRes.statusCode, HTTP_STATUS.OK);
  assert.equal(updateSettingsRes.body.data.settings.studentRegistrationOpen, false);

  // 6. AuditLogs: filter by action, targetType, adminId; verify no ipAddress or passwordHash leaked
  const auditRes = await request(app)
    .get('/api/v1/admin/audit-logs')
    .set('Cookie', adminCookie)
    .query({ action: 'PLATFORM_SETTING_UPDATED', targetType: 'PlatformSetting', adminId: admin._id });
  assert.equal(auditRes.statusCode, HTTP_STATUS.OK);
  assert.equal(auditRes.body.data.auditLogs.length, 1);
  assert.equal(auditRes.body.data.auditLogs[0].admin.email, 'admin@shadenza.test');
  assert.equal(Object.hasOwn(auditRes.body.data.auditLogs[0], 'ipAddress'), false);
  assert.equal(Object.hasOwn(auditRes.body.data.auditLogs[0].admin, 'passwordHash'), false);

  // Admin notification endpoint works
  await notificationService.createNotification({
    user: admin._id,
    type: NOTIFICATION_TYPES.SYSTEM,
    title: 'Admin Alert',
    message: 'System check OK',
  });
  const adminNotifRes = await request(app)
    .get('/api/v1/admin/notifications')
    .set('Cookie', adminCookie);
  assert.equal(adminNotifRes.statusCode, HTTP_STATUS.OK);
  assert.equal(adminNotifRes.body.data.notifications.length, 1);
});
