import { Router } from 'express';
import { authController } from '../../controllers/auth.controller.js';
import { authenticate as defaultAuthenticate } from '../../middlewares/auth.middleware.js';
import { createAuthRateLimiter } from '../../middlewares/rateLimit.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import {
  changePasswordSchema,
  forgotPasswordSchema,
  googleAuthSchema,
  loginSchema,
  refreshTokenSchema,
  registerOrganizationSchema,
  registerStudentSchema,
  resendOtpSchema,
  resetPasswordSchema,
  verifyEmailSchema,
  verifyResetOtpSchema,
} from '../../validators/auth.validator.js';

/**
 * Builds the authentication router for registration, verification, and session endpoints.
 */
export function createAuthRouter(controller = authController, options = {}) {
  const router = Router();
  const authenticate = options.authenticate || defaultAuthenticate;
  const authRateLimiter =
    options.rateLimiter ||
    createAuthRateLimiter({
      max: Number(process.env.AUTH_RATE_LIMIT_MAX_REQUESTS) || 10,
    });

  router.post(
    '/register/student',
    authRateLimiter,
    validate(registerStudentSchema),
    controller.registerStudent
  );

  router.post(
    '/register/organization',
    authRateLimiter,
    validate(registerOrganizationSchema),
    controller.registerOrganization
  );

  router.post(
    '/verify-email',
    authRateLimiter,
    validate(verifyEmailSchema),
    controller.verifyEmail
  );

  router.post(
    '/resend-otp',
    authRateLimiter,
    validate(resendOtpSchema),
    controller.resendOtp
  );

  router.post('/login', authRateLimiter, validate(loginSchema), controller.login);

  router.post('/google', authRateLimiter, validate(googleAuthSchema), controller.googleLogin);

  router.post(
    '/forgot-password',
    authRateLimiter,
    validate(forgotPasswordSchema),
    controller.forgotPassword
  );

  router.post(
    '/verify-reset-otp',
    authRateLimiter,
    validate(verifyResetOtpSchema),
    controller.verifyResetOtp
  );

  router.post(
    '/reset-password',
    authRateLimiter,
    validate(resetPasswordSchema),
    controller.resetPassword
  );

  router.post('/refresh', authRateLimiter, validate(refreshTokenSchema), controller.refresh);

  router.post('/logout', controller.logout);

  router.get('/me', authenticate, controller.getCurrentUser);

  router.post(
    '/change-password',
    authenticate,
    authRateLimiter,
    validate(changePasswordSchema),
    controller.changePassword
  );

  return router;
}

export default createAuthRouter();
