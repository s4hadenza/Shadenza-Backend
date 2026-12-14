import { Router } from 'express';
import { ROLES } from '../../constants/roles.js';
import { internshipController } from '../../controllers/internship.controller.js';
import { authenticate as defaultAuthenticate } from '../../middlewares/auth.middleware.js';
import {
  authorizeRoles,
  requireApprovedOrganization as defaultRequireApprovedOrganization,
} from '../../middlewares/role.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import {
  createInternshipSchema,
  internshipIdParamSchema,
  listInternshipsSchema,
  listMyInternshipsSchema,
  updateInternshipSchema,
  updateInternshipStatusSchema,
} from '../../validators/internship.validator.js';
import { listSavedInternshipsSchema } from '../../validators/student.validator.js';

/**
 * Builds the internship router for organization management, public browsing, and saved internships.
 */
export function createInternshipRouter(controller = internshipController, options = {}) {
  const router = Router();
  const authenticate = options.authenticate || defaultAuthenticate;
  const requireApprovedOrganization =
    options.requireApprovedOrganization || defaultRequireApprovedOrganization;
  const requireStudent = authorizeRoles(ROLES.STUDENT);

  // Organization Internship Management (must be defined before /:id)
  router.post(
    '/',
    authenticate,
    requireApprovedOrganization,
    validate(createInternshipSchema),
    controller.createInternship
  );

  router.get(
    '/organization/my',
    authenticate,
    requireApprovedOrganization,
    validate(listMyInternshipsSchema),
    controller.listOrganizationInternships
  );

  router.get(
    '/organization/mine',
    authenticate,
    requireApprovedOrganization,
    validate(listMyInternshipsSchema),
    controller.listOrganizationInternships
  );

  router.get(
    '/organization/my/:id',
    authenticate,
    requireApprovedOrganization,
    validate(internshipIdParamSchema),
    controller.getOrganizationInternshipById
  );

  router.put(
    '/organization/my/:id',
    authenticate,
    requireApprovedOrganization,
    validate(updateInternshipSchema),
    controller.updateOrganizationInternship
  );

  router.patch(
    '/organization/my/:id',
    authenticate,
    requireApprovedOrganization,
    validate(updateInternshipSchema),
    controller.updateOrganizationInternship
  );

  router.patch(
    '/organization/my/:id/status',
    authenticate,
    requireApprovedOrganization,
    validate(updateInternshipStatusSchema),
    controller.updateOrganizationInternshipStatus
  );

  // Student Saved Internships (must be defined before /:id)
  router.get(
    '/saved/my',
    authenticate,
    requireStudent,
    validate(listSavedInternshipsSchema),
    controller.listSavedInternships
  );

  router.post(
    '/:id/save',
    authenticate,
    requireStudent,
    validate(internshipIdParamSchema),
    controller.saveInternship
  );

  router.delete(
    '/:id/save',
    authenticate,
    requireStudent,
    validate(internshipIdParamSchema),
    controller.unsaveInternship
  );

  // Public Internship Browsing
  router.get('/', validate(listInternshipsSchema), controller.listPublicInternships);

  router.get('/:id', validate(internshipIdParamSchema), controller.getPublicInternshipById);

  return router;
}

export default createInternshipRouter();
