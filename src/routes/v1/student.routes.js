import { Router } from 'express';
import { ROLES } from '../../constants/roles.js';
import { studentController } from '../../controllers/student.controller.js';
import { authenticate as defaultAuthenticate } from '../../middlewares/auth.middleware.js';
import { authorizeRoles } from '../../middlewares/role.middleware.js';
import { uploadResumePdf } from '../../middlewares/upload.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { updateStudentProfileSchema } from '../../validators/student.validator.js';

/**
 * Builds the student profile router.
 */
export function createStudentRouter(controller = studentController, options = {}) {
  const router = Router();
  const authenticate = options.authenticate || defaultAuthenticate;
  const requireStudent = authorizeRoles(ROLES.STUDENT);

  router.get('/profile', authenticate, requireStudent, controller.getProfile);

  router.put(
    '/profile',
    authenticate,
    requireStudent,
    validate(updateStudentProfileSchema),
    controller.updateProfile
  );

  router.patch(
    '/profile',
    authenticate,
    requireStudent,
    validate(updateStudentProfileSchema),
    controller.updateProfile
  );

  router.post(
    '/profile/resume',
    authenticate,
    requireStudent,
    uploadResumePdf,
    controller.uploadResume
  );

  return router;
}

export default createStudentRouter();
