import { Router } from 'express';
import { ROLES } from '../../constants/roles.js';
import { reportController } from '../../controllers/report.controller.js';
import { authenticate as defaultAuthenticate } from '../../middlewares/auth.middleware.js';
import { createAuthRateLimiter } from '../../middlewares/rateLimit.middleware.js';
import { authorizeRoles } from '../../middlewares/role.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { createReportSchema } from '../../validators/report.validator.js';

/**
 * Builds the report router for student report submissions.
 */
export function createReportRouter(controller = reportController, options = {}) {
  const router = Router();
  const authenticate = options.authenticate || defaultAuthenticate;
  const requireStudent = authorizeRoles(ROLES.STUDENT);
  const reportLimiter =
    options.rateLimiter ||
    createAuthRateLimiter({
      max: Number(process.env.REPORT_RATE_LIMIT_MAX_REQUESTS) || 15,
    });

  router.post(
    '/',
    authenticate,
    requireStudent,
    reportLimiter,
    validate(createReportSchema),
    controller.createReport
  );

  return router;
}

export default createReportRouter();
