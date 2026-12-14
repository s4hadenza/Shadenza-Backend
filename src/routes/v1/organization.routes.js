import { Router } from 'express';
import { ROLES } from '../../constants/roles.js';
import { organizationController } from '../../controllers/organization.controller.js';
import { authenticate as defaultAuthenticate } from '../../middlewares/auth.middleware.js';
import { authorizeRoles } from '../../middlewares/role.middleware.js';
import {
  uploadOrgLogo,
  uploadVerificationDoc,
} from '../../middlewares/upload.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { updateOrganizationProfileSchema } from '../../validators/organization.validator.js';

/**
 * Builds the organization profile router.
 */
export function createOrganizationRouter(controller = organizationController, options = {}) {
  const router = Router();
  const authenticate = options.authenticate || defaultAuthenticate;
  const requireOrganization = authorizeRoles(ROLES.ORGANIZATION);

  router.get('/profile', authenticate, requireOrganization, controller.getProfile);

  router.put(
    '/profile',
    authenticate,
    requireOrganization,
    validate(updateOrganizationProfileSchema),
    controller.updateProfile
  );

  router.patch(
    '/profile',
    authenticate,
    requireOrganization,
    validate(updateOrganizationProfileSchema),
    controller.updateProfile
  );

  router.post(
    '/profile/verification-doc',
    authenticate,
    requireOrganization,
    uploadVerificationDoc,
    controller.uploadVerificationDoc
  );

  router.post(
    '/profile/logo',
    authenticate,
    requireOrganization,
    uploadOrgLogo,
    controller.uploadLogo
  );

  return router;
}

export default createOrganizationRouter();
