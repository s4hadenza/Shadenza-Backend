import { Router } from 'express';
import { adminController } from '../../controllers/admin.controller.js';
import { notificationController as defaultNotificationController } from '../../controllers/notification.controller.js';
import { authenticate as defaultAuthenticate } from '../../middlewares/auth.middleware.js';
import { requireAdmin as defaultRequireAdmin } from '../../middlewares/role.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import {
  adminIdParamSchema,
  listAdminApplicationsSchema,
  listAdminInternshipsSchema,
  listAdminOrganizationsSchema,
  listAdminReportsSchema,
  listAdminStudentsSchema,
  listAuditLogsSchema,
  updateAdminInternshipStatusSchema,
  updateAdminOrganizationStatusSchema,
  updateAdminReportStatusSchema,
  updateAdminStudentStatusSchema,
  updateAllowedPlatformSettingSchema,
} from '../../validators/admin.validator.js';
import {
  listNotificationsSchema,
  notificationIdParamSchema,
} from './notification.routes.js';

/**
 * Builds the admin router (Phase 8.1 & 8.2: Auth, Stats, Student & Organization Management).
 */
export function createAdminRouter(controller = adminController, options = {}) {
  const router = Router();
  const authenticate = options.authenticate || defaultAuthenticate;
  const requireAdmin = options.requireAdmin || defaultRequireAdmin;
  const notifController = options.notificationController || defaultNotificationController;

  router.get('/me', authenticate, requireAdmin, controller.getMe);
  router.get('/auth/me', authenticate, requireAdmin, controller.getMe);

  router.get('/dashboard/stats', authenticate, requireAdmin, controller.getDashboardStats);
  router.get('/stats', authenticate, requireAdmin, controller.getDashboardStats);

  // Student Management
  router.get(
    '/students',
    authenticate,
    requireAdmin,
    validate(listAdminStudentsSchema),
    controller.listStudents
  );
  router.get(
    '/students/:id',
    authenticate,
    requireAdmin,
    validate(adminIdParamSchema),
    controller.getStudentById
  );
  router.patch(
    '/students/:id/status',
    authenticate,
    requireAdmin,
    validate(updateAdminStudentStatusSchema),
    controller.updateStudentStatus
  );

  // Organization Management
  router.get(
    '/organizations',
    authenticate,
    requireAdmin,
    validate(listAdminOrganizationsSchema),
    controller.listOrganizations
  );
  router.get(
    '/organizations/:id',
    authenticate,
    requireAdmin,
    validate(adminIdParamSchema),
    controller.getOrganizationById
  );
  router.patch(
    '/organizations/:id/status',
    authenticate,
    requireAdmin,
    validate(updateAdminOrganizationStatusSchema),
    controller.updateOrganizationStatus
  );

  // Internship Moderation
  router.get(
    '/internships',
    authenticate,
    requireAdmin,
    validate(listAdminInternshipsSchema),
    controller.listInternships
  );
  router.get(
    '/internships/:id',
    authenticate,
    requireAdmin,
    validate(adminIdParamSchema),
    controller.getInternshipById
  );
  router.patch(
    '/internships/:id/status',
    authenticate,
    requireAdmin,
    validate(updateAdminInternshipStatusSchema),
    controller.updateInternshipStatus
  );

  // Reports Management
  router.get(
    '/reports',
    authenticate,
    requireAdmin,
    validate(listAdminReportsSchema),
    controller.listReports
  );
  router.get(
    '/reports/:id',
    authenticate,
    requireAdmin,
    validate(adminIdParamSchema),
    controller.getReportById
  );
  router.patch(
    '/reports/:id/status',
    authenticate,
    requireAdmin,
    validate(updateAdminReportStatusSchema),
    controller.updateReportStatus
  );

  // Admin Notifications
  router.get(
    '/notifications',
    authenticate,
    requireAdmin,
    validate(listNotificationsSchema),
    notifController.listMyNotifications
  );
  router.get('/notifications/unread-count', authenticate, requireAdmin, notifController.getUnreadCount);
  router.patch('/notifications/read-all', authenticate, requireAdmin, notifController.markAllAsRead);
  router.patch(
    '/notifications/:id/read',
    authenticate,
    requireAdmin,
    validate(notificationIdParamSchema),
    notifController.markAsRead
  );

  // Platform Settings
  router.get('/settings', authenticate, requireAdmin, controller.getSettings);
  router.patch(
    '/settings',
    authenticate,
    requireAdmin,
    validate(updateAllowedPlatformSettingSchema),
    controller.updateSettings
  );

  // Audit Logs
  router.get(
    '/audit-logs',
    authenticate,
    requireAdmin,
    validate(listAuditLogsSchema),
    controller.listAuditLogs
  );

  // Applications Overview
  router.get(
    '/applications',
    authenticate,
    requireAdmin,
    validate(listAdminApplicationsSchema),
    controller.listApplications
  );

  return router;
}

export default createAdminRouter();
