import { Router } from 'express';
import { contactController } from '../../controllers/contact.controller.js';
import { createAuthRateLimiter } from '../../middlewares/rateLimit.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { submitContactInquirySchema } from '../../validators/contact.validator.js';

/**
 * Builds the public contact and collaboration inquiry router.
 */
export function createContactRouter(controller = contactController, options = {}) {
  const router = Router();
  const contactLimiter =
    options.rateLimiter ||
    createAuthRateLimiter({
      max: Number(process.env.CONTACT_RATE_LIMIT_MAX_REQUESTS) || 10,
    });

  router.post('/', contactLimiter, validate(submitContactInquirySchema), controller.submitInquiry);

  return router;
}

export default createContactRouter();
