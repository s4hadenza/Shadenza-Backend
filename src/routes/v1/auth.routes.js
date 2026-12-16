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
  const windowMs = Number(process.env.RATE_LIMIT_WINDOW_MS) || 15 * 60 * 1000;
  const baseAuthMax = Math.max(Number(process.env.AUTH_RATE_LIMIT_MAX_REQUESTS) || 25, 25);

  const loginFailureLimiter =
    options.rateLimiter ||
    createAuthRateLimiter({
      windowMs,
      max: baseAuthMax,
      skipSuccessfulRequests: true,
    });

  const signupAndOtpLimiter =
    options.rateLimiter ||
    createAuthRateLimiter({
      windowMs,
      max: baseAuthMax,
    });

  const refreshLimiter =
    options.rateLimiter ||
    createAuthRateLimiter({
      windowMs,
      max: Math.max(baseAuthMax * 4, 100),
      skipSuccessfulRequests: true,
    });

  router.post(
    '/register/student',
    signupAndOtpLimiter,
    validate(registerStudentSchema),
    controller.registerStudent
  );

  router.post(
    '/register/organization',
    signupAndOtpLimiter,
    validate(registerOrganizationSchema),
    controller.registerOrganization
  );

  router.post(
    '/verify-email',
    loginFailureLimiter,
    validate(verifyEmailSchema),
    controller.verifyEmail
  );

  router.post(
    '/resend-otp',
    signupAndOtpLimiter,
    validate(resendOtpSchema),
    controller.resendOtp
  );

  router.post('/login', loginFailureLimiter, validate(loginSchema), controller.login);

  router.post('/google', loginFailureLimiter, validate(googleAuthSchema), controller.googleLogin);

  router.post(
    '/forgot-password',
    signupAndOtpLimiter,
    validate(forgotPasswordSchema),
    controller.forgotPassword
  );

  router.post(
    '/verify-reset-otp',
    loginFailureLimiter,
    validate(verifyResetOtpSchema),
    controller.verifyResetOtp
  );

  router.post(
    '/reset-password',
    loginFailureLimiter,
    validate(resetPasswordSchema),
    controller.resetPassword
  );

  router.post('/refresh', refreshLimiter, validate(refreshTokenSchema), controller.refresh);

  router.post('/logout', controller.logout);

  router.get('/me', authenticate, controller.getCurrentUser);

  router.post(
    '/change-password',
    authenticate,
    loginFailureLimiter,
    validate(changePasswordSchema),
    controller.changePassword
  );

  return router;
}

export default createAuthRouter();
