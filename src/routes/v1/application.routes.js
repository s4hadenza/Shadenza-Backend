import { Router } from 'express';
import { ROLES } from '../../constants/roles.js';
import { applicationController } from '../../controllers/application.controller.js';
import { authenticate as defaultAuthenticate } from '../../middlewares/auth.middleware.js';
import { createAuthRateLimiter } from '../../middlewares/rateLimit.middleware.js';
import {
  authorizeRoles,
  requireApprovedOrganization as defaultRequireApprovedOrganization,
} from '../../middlewares/role.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import {
  applicationIdParamSchema,
  createApplicationSchema,
  listInternshipApplicationsSchema,
  listMyApplicationsSchema,
  listOrganizationApplicationsSchema,
  submitApplicationBodySchema,
  updateApplicationStatusSchema,
  updateOrganizationApplicationStatusSchema,
} from '../../validators/application.validator.js';

/**
 * Builds the application router for student submissions and organization applicant management.
 */
export function createApplicationRouter(controller = applicationController, options = {}) {
  const router = Router();
  const authenticate = options.authenticate || defaultAuthenticate;
  const requireApprovedOrganization =
    options.requireApprovedOrganization || defaultRequireApprovedOrganization;
  const requireStudent = authorizeRoles(ROLES.STUDENT);
  const applicationSubmitLimiter =
    options.rateLimiter ||
    createAuthRateLimiter({
      max: Number(process.env.APPLICATION_RATE_LIMIT_MAX_REQUESTS) || 20,
    });

  // Student Application APIs
  router.post(
    '/',
    authenticate,
    requireStudent,
    applicationSubmitLimiter,
    validate(submitApplicationBodySchema),
    controller.submitApplication
  );

  router.post(
    '/internships/:internshipId',
    authenticate,
    requireStudent,
    applicationSubmitLimiter,
    validate(createApplicationSchema),
    controller.submitApplication
  );

  router.get(
    '/my',
    authenticate,
    requireStudent,
    validate(listMyApplicationsSchema),
    controller.listMyApplications
  );

  router.get(
    '/me',
    authenticate,
    requireStudent,
    validate(listMyApplicationsSchema),
    controller.listMyApplications
  );

  router.get(
    '/my/:id',
    authenticate,
    requireStudent,
    validate(applicationIdParamSchema),
    controller.getMyApplicationById
  );

  // Organization Applicant Management APIs
  router.get(
    '/organization',
    authenticate,
    requireApprovedOrganization,
    validate(listOrganizationApplicationsSchema),
    controller.listOrganizationApplications
  );

  router.get(
    '/organization/:id',
    authenticate,
    requireApprovedOrganization,
    validate(applicationIdParamSchema),
    controller.getOrganizationApplicationById
  );

  router.patch(
    '/organization/:id/status',
    authenticate,
    requireApprovedOrganization,
    validate(updateOrganizationApplicationStatusSchema),
    controller.updateOrganizationApplicationStatus
  );

  router.get(
    '/internships/:internshipId',
    authenticate,
    requireApprovedOrganization,
    validate(listInternshipApplicationsSchema),
    controller.listOrganizationApplications
  );

  router.patch(
    '/:applicationId/status',
    authenticate,
    requireApprovedOrganization,
    validate(updateApplicationStatusSchema),
    controller.updateOrganizationApplicationStatus
  );

  return router;
}

export default createApplicationRouter();
