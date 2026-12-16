import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { getEnv } from '../config/env.js';
import { verifyGoogleAccessToken, verifyGoogleIdToken } from '../config/google.js';
import { HTTP_STATUS } from '../constants/httpStatus.js';
import { ROLES } from '../constants/roles.js';
import { Organization, ORGANIZATION_STATUSES } from '../models/Organization.js';
import { PlatformSetting } from '../models/PlatformSetting.js';
import { StudentProfile, STUDENT_APPROVAL_STATUS } from '../models/StudentProfile.js';
import { ACCOUNT_STATUSES, AUTH_PROVIDERS, User } from '../models/User.js';
import { ApiError } from '../utils/ApiError.js';
import { hashPassword, verifyPassword } from '../utils/password.js';
import {
  generateAccessToken,
  generateOtp,
  generatePasswordResetToken,
  generateRefreshToken,
  getOtpExpiryDate,
  hashOtp,
  hashToken,
  verifyHashedToken,
  verifyOtpHash,
  verifyRefreshToken,
} from '../utils/tokens.js';
import { emailService as defaultEmailService } from './email.service.js';

const MAX_OTP_ATTEMPTS = 5;

function normalizeEmail(email) {
  return String(email).trim().toLowerCase();
}

function buildSlugFromName(name) {
  const base = String(name)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return base || `org-${Date.now()}`;
}

function sanitizeUser(userDoc) {
  const plain = typeof userDoc.toJSON === 'function' ? userDoc.toJSON() : { ...userDoc };
  return {
    id: String(plain._id || plain.id),
    fullName: plain.fullName,
    email: plain.email,
    role: plain.role,
    authProvider: plain.authProvider,
    isEmailVerified: Boolean(plain.isEmailVerified),
    accountStatus: plain.accountStatus,
  };
}

function isStandaloneTransactionError(err) {
  const msg = String(err?.message || '');
  return (
    err?.code === 20 ||
    err?.codeName === 'IllegalOperation' ||
    msg.includes('Transaction numbers are only allowed on a replica set member or mongos')
  );
}

async function defaultRunInTransaction(work) {
  if (mongoose.connection.readyState !== 1) {
    return work(null);
  }

  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await work(session);
    });
    return result;
  } catch (err) {
    if (isStandaloneTransactionError(err)) {
      return work(null);
    }
    throw err;
  } finally {
    await session.endSession();
  }
}

function mapDuplicateKeyError(err) {
  if (err?.code !== 11000) {
    return err;
  }
  if (err?.keyPattern?.slug) {
    return new ApiError(HTTP_STATUS.CONFLICT, 'Organization slug is already taken');
  }
  if (err?.keyPattern?.googleId) {
    return new ApiError(HTTP_STATUS.CONFLICT, 'Google account is already linked');
  }
  return new ApiError(HTTP_STATUS.CONFLICT, 'Email is already registered');
}

/**
 * Factory for authentication service, enabling clean unit testing with mocked dependencies.
 */
export function createAuthService({
  UserModel = User,
  StudentProfileModel = StudentProfile,
  OrganizationModel = Organization,
  PlatformSettingModel = PlatformSetting,
  emailService = defaultEmailService,
  googleTokenVerifier = verifyGoogleIdToken,
  googleAccessTokenVerifier = verifyGoogleAccessToken,
  passwordHasher = hashPassword,
  passwordVerifier = verifyPassword,
  otpGenerator = generateOtp,
  otpHasher = hashOtp,
  otpVerifier = verifyOtpHash,
  otpExpiryResolver = getOtpExpiryDate,
  passwordResetTokenGenerator = generatePasswordResetToken,
  accessTokenGenerator = generateAccessToken,
  refreshTokenGenerator = generateRefreshToken,
  refreshTokenVerifier = verifyRefreshToken,
  tokenHasher = hashToken,
  hashedTokenVerifier = verifyHashedToken,
  sessionIdGenerator = () => crypto.randomUUID(),
  getEnvConfig = getEnv,
  runInTransaction = defaultRunInTransaction,
} = {}) {
  async function createOtpPayload(env) {
    const otp = otpGenerator();
    const otpHash = otpHasher(otp);
    const otpExpiresAt = otpExpiryResolver(env);
    return { otp, otpHash, otpExpiresAt };
  }

  async function registerStudent(input, envOverride) {
    const env = envOverride || getEnvConfig();
    const email = normalizeEmail(input.email);
    const fullName = String(input.fullName).trim();

    if (PlatformSettingModel && typeof PlatformSettingModel.findOne === 'function') {
      const regSetting = await PlatformSettingModel.findOne({ key: 'studentRegistrationOpen' });
      if (regSetting && regSetting.value === false) {
        throw new ApiError(HTTP_STATUS.FORBIDDEN, 'Student registration is currently disabled');
      }
    }

    const existingUser = await UserModel.findOne({ email });
    if (existingUser) {
      throw new ApiError(HTTP_STATUS.CONFLICT, 'Email is already registered');
    }

    const passwordHash = await passwordHasher(input.password);
    const { otp, otpHash, otpExpiresAt } = await createOtpPayload(env);
    const now = new Date();

    try {
      return await runInTransaction(async (session) => {
        const sessionOpts = session ? { session } : undefined;
        const [createdUser] = await UserModel.create(
          [
            {
              fullName,
              email,
              passwordHash,
              authProvider: AUTH_PROVIDERS.LOCAL,
              role: ROLES.STUDENT,
              isEmailVerified: false,
              accountStatus: ACCOUNT_STATUSES.ACTIVE,
              emailVerificationOtpHash: otpHash,
              emailVerificationOtpExpiresAt: otpExpiresAt,
              emailVerificationOtpAttempts: 0,
              emailVerificationOtpLastSentAt: now,
            },
          ],
          sessionOpts
        );

        let createdProfile;
        try {
          [createdProfile] = await StudentProfileModel.create(
            [
              {
                user: createdUser._id,
                status: STUDENT_APPROVAL_STATUS.APPROVED,
                approvedAt: now,
              },
            ],
            sessionOpts
          );

          await emailService.sendVerificationOtpEmail(
            {
              to: email,
              fullName,
              otp,
              expiresInMinutes: env.OTP_EXPIRY_MINUTES,
            },
            env
          );
        } catch (innerErr) {
          // Compensating cleanup only when running without a DB transaction session
          if (!session) {
            if (createdProfile?._id && typeof StudentProfileModel.deleteOne === 'function') {
              await StudentProfileModel.deleteOne({ _id: createdProfile._id }).catch(() => {});
            }
            if (createdUser?._id && typeof UserModel.deleteOne === 'function') {
              await UserModel.deleteOne({ _id: createdUser._id }).catch(() => {});
            }
          }
          throw innerErr;
        }

        return {
          user: sanitizeUser(createdUser),
          approvalStatus: createdProfile.status,
        };
      });
    } catch (err) {
      throw mapDuplicateKeyError(err);
    }
  }

  async function registerOrganization(input, envOverride) {
    const env = envOverride || getEnvConfig();
    const email = normalizeEmail(input.email);
    const fullName = String(input.fullName).trim();
    const organizationName = String(input.organizationName).trim();
    const hasExplicitSlug = Boolean(input.slug && String(input.slug).trim());
    let slug = hasExplicitSlug
      ? String(input.slug).trim().toLowerCase()
      : buildSlugFromName(organizationName);

    const existingUser = await UserModel.findOne({ email });
    if (existingUser) {
      throw new ApiError(HTTP_STATUS.CONFLICT, 'Email is already registered');
    }

    const existingSlug = await OrganizationModel.findOne({ slug });
    if (existingSlug) {
      if (hasExplicitSlug) {
        throw new ApiError(HTTP_STATUS.CONFLICT, 'Organization slug is already taken');
      }
      slug = `${slug}-${crypto.randomBytes(2).toString('hex')}`;
    }

    const passwordHash = await passwordHasher(input.password);
    const { otp, otpHash, otpExpiresAt } = await createOtpPayload(env);
    const now = new Date();

    try {
      return await runInTransaction(async (session) => {
        const sessionOpts = session ? { session } : undefined;
        const [createdUser] = await UserModel.create(
          [
            {
              fullName,
              email,
              passwordHash,
              authProvider: AUTH_PROVIDERS.LOCAL,
              role: ROLES.ORGANIZATION,
              isEmailVerified: false,
              accountStatus: ACCOUNT_STATUSES.ACTIVE,
              emailVerificationOtpHash: otpHash,
              emailVerificationOtpExpiresAt: otpExpiresAt,
              emailVerificationOtpAttempts: 0,
              emailVerificationOtpLastSentAt: now,
            },
          ],
          sessionOpts
        );

        let createdOrg;
        try {
          [createdOrg] = await OrganizationModel.create(
            [
              {
                user: createdUser._id,
                organizationName,
                slug,
                industry: input.industry || '',
                location: input.location || '',
                website: input.website ?? null,
                contactPhone: input.contactPhone ?? null,
                status: ORGANIZATION_STATUSES.PENDING,
              },
            ],
            sessionOpts
          );

          await emailService.sendVerificationOtpEmail(
            {
              to: email,
              fullName,
              otp,
              expiresInMinutes: env.OTP_EXPIRY_MINUTES,
            },
            env
          );
        } catch (innerErr) {
          if (!session) {
            if (createdOrg?._id && typeof OrganizationModel.deleteOne === 'function') {
              await OrganizationModel.deleteOne({ _id: createdOrg._id }).catch(() => {});
            }
            if (createdUser?._id && typeof UserModel.deleteOne === 'function') {
              await UserModel.deleteOne({ _id: createdUser._id }).catch(() => {});
            }
          }
          throw innerErr;
        }

        return {
          user: sanitizeUser(createdUser),
          organization: {
            id: String(createdOrg._id || createdOrg.id),
            organizationName: createdOrg.organizationName,
            slug: createdOrg.slug,
            status: createdOrg.status,
          },
        };
      });
    } catch (err) {
      throw mapDuplicateKeyError(err);
    }
  }

  async function verifyEmail(input) {
    const email = normalizeEmail(input.email);
    const otp = String(input.otp).trim();

    const user = await UserModel.findOne({ email }).select(
      '+emailVerificationOtpHash +emailVerificationOtpExpiresAt +emailVerificationOtpAttempts'
    );

    if (!user) {
      throw new ApiError(HTTP_STATUS.BAD_REQUEST, 'Invalid or expired verification OTP');
    }

    if (user.isEmailVerified) {
      throw new ApiError(HTTP_STATUS.BAD_REQUEST, 'Email is already verified');
    }

    if (!user.emailVerificationOtpHash || !user.emailVerificationOtpExpiresAt) {
      throw new ApiError(HTTP_STATUS.BAD_REQUEST, 'Invalid or expired verification OTP');
    }

    if (new Date(user.emailVerificationOtpExpiresAt).getTime() <= Date.now()) {
      throw new ApiError(HTTP_STATUS.BAD_REQUEST, 'Verification OTP has expired');
    }

    if ((user.emailVerificationOtpAttempts || 0) >= MAX_OTP_ATTEMPTS) {
      throw new ApiError(
        HTTP_STATUS.TOO_MANY_REQUESTS,
        'Too many invalid OTP attempts. Please request a new OTP'
      );
    }

    const isMatch = otpVerifier(otp, user.emailVerificationOtpHash);
    if (!isMatch) {
      user.emailVerificationOtpAttempts = (user.emailVerificationOtpAttempts || 0) + 1;
      await user.save();
      throw new ApiError(HTTP_STATUS.BAD_REQUEST, 'Invalid verification OTP');
    }

    user.isEmailVerified = true;
    user.emailVerificationOtpHash = null;
    user.emailVerificationOtpExpiresAt = null;
    user.emailVerificationOtpAttempts = 0;
    user.emailVerificationOtpLastSentAt = null;
    await user.save();

    return {
      user: sanitizeUser(user),
    };
  }

  async function resendOtp(input, envOverride) {
    const env = envOverride || getEnvConfig();
    const email = normalizeEmail(input.email);
    const genericMessage =
      'If an unverified account exists for this email, a new verification OTP has been sent.';

    const user = await UserModel.findOne({ email }).select('+emailVerificationOtpLastSentAt');
    if (!user || user.isEmailVerified) {
      return { message: genericMessage };
    }

    const cooldownMs = (env.OTP_RESEND_COOLDOWN_SECONDS || 60) * 1000;
    if (
      user.emailVerificationOtpLastSentAt &&
      Date.now() - new Date(user.emailVerificationOtpLastSentAt).getTime() < cooldownMs
    ) {
      throw new ApiError(
        HTTP_STATUS.TOO_MANY_REQUESTS,
        'Please wait before requesting another verification OTP'
      );
    }

    const { otp, otpHash, otpExpiresAt } = await createOtpPayload(env);
    user.emailVerificationOtpHash = otpHash;
    user.emailVerificationOtpExpiresAt = otpExpiresAt;
    user.emailVerificationOtpAttempts = 0;
    user.emailVerificationOtpLastSentAt = new Date();
    await user.save();

    await emailService.sendVerificationOtpEmail(
      {
        to: user.email,
        fullName: user.fullName,
        otp,
        expiresInMinutes: env.OTP_EXPIRY_MINUTES,
      },
      env
    );

    return { message: genericMessage };
  }

  async function resolveRoleContext(user, { enforceStudentApproval = true } = {}) {
    const userId = user._id || user.id;

    if (user.role === ROLES.STUDENT) {
      const studentProfile = await StudentProfileModel.findOne({ user: userId });
      if (enforceStudentApproval) {
        if (!studentProfile) {
          throw new ApiError(HTTP_STATUS.FORBIDDEN, 'Student profile not found');
        }
        if (studentProfile.status === STUDENT_APPROVAL_STATUS.REJECTED) {
          throw new ApiError(HTTP_STATUS.FORBIDDEN, 'Your student account has been rejected');
        }
      }
      return {
        approvalStatus: studentProfile?.status ?? STUDENT_APPROVAL_STATUS.APPROVED,
      };
    }

    if (user.role === ROLES.ORGANIZATION) {
      const organization = await OrganizationModel.findOne({ user: userId });
      if (!organization) {
        throw new ApiError(HTTP_STATUS.FORBIDDEN, 'Organization profile not found');
      }
      if (organization.status === ORGANIZATION_STATUSES.BLOCKED) {
        throw new ApiError(HTTP_STATUS.FORBIDDEN, 'Organization account is blocked');
      }
      return {
        organizationStatus: organization.status,
        organization: {
          id: String(organization._id || organization.id),
          organizationName: organization.organizationName,
          slug: organization.slug,
          status: organization.status,
        },
      };
    }

    if (user.role === ROLES.ADMIN) {
      return {};
    }

    throw new ApiError(HTTP_STATUS.FORBIDDEN, 'Invalid account role');
  }

  async function validateAccountEligibility(user) {
    if (user.accountStatus === ACCOUNT_STATUSES.BLOCKED) {
      throw new ApiError(HTTP_STATUS.FORBIDDEN, 'Account is blocked');
    }

    if (!user.isEmailVerified) {
      throw new ApiError(HTTP_STATUS.FORBIDDEN, 'Please verify your email before logging in');
    }

    return resolveRoleContext(user, { enforceStudentApproval: true });
  }

  function issueSessionTokens(user, env) {
    const userId = String(user._id || user.id);
    const jti = sessionIdGenerator();
    const accessToken = accessTokenGenerator({ sub: userId, role: user.role }, env);
    const refreshToken = refreshTokenGenerator({ sub: userId, role: user.role, jti }, env);
    user.refreshTokenHash = tokenHasher(refreshToken);
    return { accessToken, refreshToken };
  }

  async function login(input, envOverride) {
    const env = envOverride || getEnvConfig();
    const email = normalizeEmail(input.email);

    const user = await UserModel.findOne({ email }).select('+passwordHash');
    if (!user) {
      throw new ApiError(
        HTTP_STATUS.NOT_FOUND,
        'Account not found. Please register your account first.'
      );
    }

    const isPasswordValid = user.passwordHash
      ? await passwordVerifier(input.password, user.passwordHash)
      : false;

    if (!isPasswordValid) {
      throw new ApiError(HTTP_STATUS.UNAUTHORIZED, 'Invalid email or password');
    }

    const roleContext = await validateAccountEligibility(user);
    if (user.role === ROLES.ADMIN) {
      const rawAllowlist = env?.ADMIN_ALLOWED_EMAILS || '';
      const allowlist = String(rawAllowlist)
        .split(',')
        .map((e) => e.trim().toLowerCase())
        .filter(Boolean);
      if (allowlist.length > 0 && !allowlist.includes(normalizeEmail(user.email))) {
        throw new ApiError(HTTP_STATUS.FORBIDDEN, 'Admin account is not authorized');
      }
    }
    const tokens = issueSessionTokens(user, env);
    user.lastLoginAt = new Date();
    await user.save();

    return {
      user: sanitizeUser(user),
      ...roleContext,
      tokens,
    };
  }

  async function refreshTokens(rawRefreshToken, envOverride) {
    const env = envOverride || getEnvConfig();
    if (!rawRefreshToken || typeof rawRefreshToken !== 'string' || !rawRefreshToken.trim()) {
      throw new ApiError(HTTP_STATUS.UNAUTHORIZED, 'Refresh token missing');
    }

    const trimmedToken = rawRefreshToken.trim();
    let decoded;
    try {
      decoded = refreshTokenVerifier(trimmedToken, env);
    } catch (err) {
      const message =
        err?.name === 'TokenExpiredError' ? 'Refresh token expired' : 'Invalid refresh token';
      throw new ApiError(HTTP_STATUS.UNAUTHORIZED, message);
    }

    const userId = decoded?.sub || decoded?.userId || decoded?.id;
    if (!userId) {
      throw new ApiError(HTTP_STATUS.UNAUTHORIZED, 'Invalid refresh token payload');
    }

    let user;
    try {
      user = await UserModel.findById(userId).select('+refreshTokenHash');
    } catch (err) {
      if (err?.name === 'CastError') {
        throw new ApiError(HTTP_STATUS.UNAUTHORIZED, 'Invalid refresh token payload');
      }
      throw err;
    }

    if (!user) {
      throw new ApiError(HTTP_STATUS.UNAUTHORIZED, 'Authenticated user not found');
    }

    // Detect revoked or replayed refresh tokens and invalidate active session state.
    if (!user.refreshTokenHash || !hashedTokenVerifier(trimmedToken, user.refreshTokenHash)) {
      if (user.refreshTokenHash) {
        user.refreshTokenHash = null;
        await user.save();
      }
      throw new ApiError(HTTP_STATUS.UNAUTHORIZED, 'Refresh token has been revoked');
    }

    const roleContext = await validateAccountEligibility(user);
    if (user.role === ROLES.ADMIN) {
      const rawAllowlist = env?.ADMIN_ALLOWED_EMAILS || '';
      const allowlist = String(rawAllowlist)
        .split(',')
        .map((e) => e.trim().toLowerCase())
        .filter(Boolean);
      if (allowlist.length > 0 && !allowlist.includes(normalizeEmail(user.email))) {
        throw new ApiError(HTTP_STATUS.FORBIDDEN, 'Admin account is not authorized');
      }
    }
    const tokens = issueSessionTokens(user, env);
    await user.save();

    return {
      user: sanitizeUser(user),
      ...roleContext,
      tokens,
    };
  }

  async function logout({ refreshToken, userId } = {}, envOverride) {
    const env = envOverride || getEnvConfig();

    if (refreshToken && typeof refreshToken === 'string' && refreshToken.trim()) {
      const trimmedToken = refreshToken.trim();
      try {
        const decoded = refreshTokenVerifier(trimmedToken, env);
        const tokenUserId = decoded?.sub || decoded?.userId || decoded?.id;
        if (tokenUserId) {
          const user = await UserModel.findById(tokenUserId).select('+refreshTokenHash');
          if (
            user &&
            user.refreshTokenHash &&
            hashedTokenVerifier(trimmedToken, user.refreshTokenHash)
          ) {
            user.refreshTokenHash = null;
            await user.save();
          }
        }
      } catch {
        // Ignore invalid/expired refresh tokens so logout remains idempotent.
      }
      return { loggedOut: true };
    }

    if (userId) {
      const user = await UserModel.findById(userId).select('+refreshTokenHash');
      if (user && user.refreshTokenHash) {
        user.refreshTokenHash = null;
        await user.save();
      }
    }

    return { loggedOut: true };
  }

  async function getCurrentUser(authUser) {
    const userId = authUser?._id || authUser?.id;
    if (!userId) {
      throw new ApiError(HTTP_STATUS.UNAUTHORIZED, 'Authentication required');
    }

    const roleContext = await resolveRoleContext(authUser, { enforceStudentApproval: false });
    return {
      user: sanitizeUser(authUser),
      ...roleContext,
    };
  }

  async function forgotPassword(input, envOverride) {
    const env = envOverride || getEnvConfig();
    const email = normalizeEmail(input.email);
    const genericMessage =
      'If an account exists for this email, a password reset OTP has been sent.';

    const user = await UserModel.findOne({ email }).select('+resetPasswordOtpLastSentAt');
    if (!user || user.accountStatus === ACCOUNT_STATUSES.BLOCKED) {
      return { message: genericMessage };
    }

    const cooldownMs = (env.OTP_RESEND_COOLDOWN_SECONDS || 60) * 1000;
    if (
      user.resetPasswordOtpLastSentAt &&
      Date.now() - new Date(user.resetPasswordOtpLastSentAt).getTime() < cooldownMs
    ) {
      // Return the same generic response without sending another email to prevent account enumeration.
      return { message: genericMessage };
    }

    const { otp, otpHash, otpExpiresAt } = await createOtpPayload(env);
    user.resetPasswordOtpHash = otpHash;
    user.resetPasswordOtpExpiresAt = otpExpiresAt;
    user.resetPasswordOtpAttempts = 0;
    user.resetPasswordOtpLastSentAt = new Date();
    user.resetPasswordTokenHash = null;
    user.resetPasswordExpiresAt = null;
    await user.save();

    await emailService.sendPasswordResetOtpEmail(
      {
        to: user.email,
        fullName: user.fullName,
        otp,
        expiresInMinutes: env.OTP_EXPIRY_MINUTES ?? env.OTP_EXPIRES_MINUTES ?? 10,
      },
      env
    );

    return { message: genericMessage };
  }

  async function verifyResetOtp(input, envOverride) {
    const env = envOverride || getEnvConfig();
    const email = normalizeEmail(input.email);
    const otp = String(input.otp).trim();

    const user = await UserModel.findOne({ email }).select(
      '+resetPasswordOtpHash +resetPasswordOtpExpiresAt +resetPasswordOtpAttempts +resetPasswordTokenHash +resetPasswordExpiresAt'
    );

    if (
      !user ||
      user.accountStatus === ACCOUNT_STATUSES.BLOCKED ||
      !user.resetPasswordOtpHash ||
      !user.resetPasswordOtpExpiresAt
    ) {
      throw new ApiError(HTTP_STATUS.BAD_REQUEST, 'Invalid or expired password reset OTP');
    }

    if (new Date(user.resetPasswordOtpExpiresAt).getTime() <= Date.now()) {
      throw new ApiError(HTTP_STATUS.BAD_REQUEST, 'Password reset OTP has expired');
    }

    if ((user.resetPasswordOtpAttempts || 0) >= MAX_OTP_ATTEMPTS) {
      throw new ApiError(
        HTTP_STATUS.TOO_MANY_REQUESTS,
        'Too many invalid OTP attempts. Please request a new OTP'
      );
    }

    const isMatch = otpVerifier(otp, user.resetPasswordOtpHash);
    if (!isMatch) {
      user.resetPasswordOtpAttempts = (user.resetPasswordOtpAttempts || 0) + 1;
      await user.save();
      throw new ApiError(HTTP_STATUS.BAD_REQUEST, 'Invalid password reset OTP');
    }

    const { rawToken, tokenHash, expiresAt } = passwordResetTokenGenerator(env);
    user.resetPasswordOtpHash = null;
    user.resetPasswordOtpExpiresAt = null;
    user.resetPasswordOtpAttempts = 0;
    user.resetPasswordTokenHash = tokenHash;
    user.resetPasswordExpiresAt = expiresAt;
    await user.save();

    return {
      resetToken: rawToken,
      expiresAt,
    };
  }

  async function resetPassword(input) {
    const rawToken = String(input.resetToken || input.token || '').trim();
    let user;

    if (rawToken) {
      const tokenHash = tokenHasher(rawToken);
      user = await UserModel.findOne({ resetPasswordTokenHash: tokenHash }).select(
        '+resetPasswordTokenHash +resetPasswordExpiresAt +resetPasswordOtpHash +resetPasswordOtpExpiresAt +resetPasswordOtpAttempts +resetPasswordOtpLastSentAt +refreshTokenHash +passwordHash'
      );

      if (
        !user ||
        !user.resetPasswordTokenHash ||
        !hashedTokenVerifier(rawToken, user.resetPasswordTokenHash)
      ) {
        throw new ApiError(HTTP_STATUS.BAD_REQUEST, 'Invalid or expired password reset token');
      }

      if (user.accountStatus === ACCOUNT_STATUSES.BLOCKED) {
        throw new ApiError(HTTP_STATUS.FORBIDDEN, 'Account is blocked');
      }

      if (!user.resetPasswordExpiresAt || new Date(user.resetPasswordExpiresAt).getTime() <= Date.now()) {
        user.resetPasswordTokenHash = null;
        user.resetPasswordExpiresAt = null;
        await user.save();
        throw new ApiError(HTTP_STATUS.BAD_REQUEST, 'Password reset token has expired');
      }
    } else if (input.email && input.otp) {
      const email = normalizeEmail(input.email);
      const otp = String(input.otp).trim();
      user = await UserModel.findOne({ email }).select(
        '+resetPasswordOtpHash +resetPasswordOtpExpiresAt +resetPasswordOtpAttempts +resetPasswordOtpLastSentAt +resetPasswordTokenHash +resetPasswordExpiresAt +refreshTokenHash +passwordHash'
      );

      if (
        !user ||
        user.accountStatus === ACCOUNT_STATUSES.BLOCKED ||
        !user.resetPasswordOtpHash ||
        !user.resetPasswordOtpExpiresAt
      ) {
        throw new ApiError(HTTP_STATUS.BAD_REQUEST, 'Invalid or expired password reset OTP');
      }

      if (new Date(user.resetPasswordOtpExpiresAt).getTime() <= Date.now()) {
        throw new ApiError(HTTP_STATUS.BAD_REQUEST, 'Password reset OTP has expired');
      }

      if ((user.resetPasswordOtpAttempts || 0) >= MAX_OTP_ATTEMPTS) {
        throw new ApiError(
          HTTP_STATUS.TOO_MANY_REQUESTS,
          'Too many invalid OTP attempts. Please request a new OTP'
        );
      }

      const isMatch = otpVerifier(otp, user.resetPasswordOtpHash);
      if (!isMatch) {
        user.resetPasswordOtpAttempts = (user.resetPasswordOtpAttempts || 0) + 1;
        await user.save();
        throw new ApiError(HTTP_STATUS.BAD_REQUEST, 'Invalid password reset OTP');
      }
    } else {
      throw new ApiError(
        HTTP_STATUS.BAD_REQUEST,
        'Either reset token or email with 6-digit OTP is required'
      );
    }

    user.passwordHash = await passwordHasher(input.newPassword);
    user.resetPasswordOtpHash = null;
    user.resetPasswordOtpExpiresAt = null;
    user.resetPasswordOtpAttempts = 0;
    user.resetPasswordOtpLastSentAt = null;
    user.resetPasswordTokenHash = null;
    user.resetPasswordExpiresAt = null;
    user.refreshTokenHash = null;
    await user.save();

    return { reset: true };
  }

  async function googleLogin(input, envOverride) {
    const env = envOverride || getEnvConfig();
    const googleClaims = input.idToken
      ? await googleTokenVerifier(input.idToken, env)
      : await googleAccessTokenVerifier(input.accessToken, env);
    const email = normalizeEmail(googleClaims.email);
    const googleId = String(googleClaims.googleId).trim();

    const userByGoogleId = await UserModel.findOne({ googleId });
    const userByEmail = await UserModel.findOne({ email });

    if (
      userByGoogleId &&
      userByEmail &&
      String(userByGoogleId._id || userByGoogleId.id) !== String(userByEmail._id || userByEmail.id)
    ) {
      throw new ApiError(HTTP_STATUS.CONFLICT, 'Google account conflicts with an existing account');
    }

    let user = userByGoogleId || userByEmail;

    if (user) {
      if (user.accountStatus === ACCOUNT_STATUSES.BLOCKED) {
        throw new ApiError(HTTP_STATUS.FORBIDDEN, 'Account is blocked');
      }

      if (user.role === ROLES.ADMIN) {
        throw new ApiError(HTTP_STATUS.FORBIDDEN, 'Admin accounts cannot sign in with Google');
      }

      if (user.googleId && user.googleId !== googleId) {
        throw new ApiError(
          HTTP_STATUS.CONFLICT,
          'This email is already linked to a different Google account'
        );
      }

      let needsSave = false;
      if (!user.googleId) {
        user.googleId = googleId;
        needsSave = true;
      }
      if (!user.isEmailVerified) {
        user.isEmailVerified = true;
        user.emailVerificationOtpHash = null;
        user.emailVerificationOtpExpiresAt = null;
        user.emailVerificationOtpAttempts = 0;
        user.emailVerificationOtpLastSentAt = null;
        needsSave = true;
      }
      if (needsSave) {
        await user.save();
      }

      const roleContext = await validateAccountEligibility(user);
      const tokens = issueSessionTokens(user, env);
      user.lastLoginAt = new Date();
      await user.save();

      return {
        user: sanitizeUser(user),
        ...roleContext,
        tokens,
      };
    }

    if (input.role === ROLES.ADMIN) {
      throw new ApiError(HTTP_STATUS.FORBIDDEN, 'Admin accounts cannot be created via Google login');
    }

    if (input.role && input.role !== ROLES.STUDENT) {
      throw new ApiError(
        HTTP_STATUS.BAD_REQUEST,
        'Only student accounts can be created via Google login'
      );
    }

    if (PlatformSettingModel && typeof PlatformSettingModel.findOne === 'function') {
      const openSetting = await PlatformSettingModel.findOne({ key: 'studentRegistrationOpen' });
      const legacySetting = openSetting
        ? null
        : await PlatformSettingModel.findOne({ key: 'allowStudentRegistration' });
      const activeSetting = openSetting || legacySetting;
      if (activeSetting && activeSetting.value === false) {
        throw new ApiError(HTTP_STATUS.FORBIDDEN, 'Student registration is currently disabled');
      }
    }

    const fullName = googleClaims.fullName || email.split('@')[0] || 'Student User';

    let createdUser;
    try {
      createdUser = await runInTransaction(async (session) => {
        const sessionOpts = session ? { session } : undefined;
        const [newUser] = await UserModel.create(
          [
            {
              fullName,
              email,
              passwordHash: null,
              googleId,
              authProvider: AUTH_PROVIDERS.GOOGLE,
              role: ROLES.STUDENT,
              isEmailVerified: true,
              accountStatus: ACCOUNT_STATUSES.ACTIVE,
            },
          ],
          sessionOpts
        );

        let createdProfile;
        try {
          [createdProfile] = await StudentProfileModel.create(
            [
              {
                user: newUser._id,
                status: STUDENT_APPROVAL_STATUS.APPROVED,
                approvedAt: new Date(),
              },
            ],
            sessionOpts
          );
        } catch (innerErr) {
          if (!session) {
            if (createdProfile?._id && typeof StudentProfileModel.deleteOne === 'function') {
              await StudentProfileModel.deleteOne({ _id: createdProfile._id }).catch(() => {});
            }
            if (newUser?._id && typeof UserModel.deleteOne === 'function') {
              await UserModel.deleteOne({ _id: newUser._id }).catch(() => {});
            }
          }
          throw innerErr;
        }

        return newUser;
      });
    } catch (err) {
      throw mapDuplicateKeyError(err);
    }

    const roleContext = await validateAccountEligibility(createdUser);
    const tokens = issueSessionTokens(createdUser, env);
    createdUser.lastLoginAt = new Date();
    await createdUser.save();

    return {
      user: sanitizeUser(createdUser),
      ...roleContext,
      tokens,
    };
  }

  async function changePassword(userId, { currentPassword, newPassword }, envOverride) {
    const env = envOverride || getEnvConfig();
    const user = await UserModel.findById(userId).select('+passwordHash');
    if (!user) {
      throw new ApiError(HTTP_STATUS.UNAUTHORIZED, 'User not found');
    }
    if (user.accountStatus === ACCOUNT_STATUSES.BLOCKED) {
      throw new ApiError(HTTP_STATUS.FORBIDDEN, 'Account is blocked');
    }
    if (!user.passwordHash) {
      throw new ApiError(HTTP_STATUS.BAD_REQUEST, 'Password login is not enabled for this account');
    }

    const isCurrentValid = await passwordVerifier(currentPassword, user.passwordHash);
    if (!isCurrentValid) {
      throw new ApiError(HTTP_STATUS.UNAUTHORIZED, 'Current password is incorrect');
    }

    if (currentPassword === newPassword) {
      throw new ApiError(
        HTTP_STATUS.BAD_REQUEST,
        'New password must be different from current password'
      );
    }

    user.passwordHash = await passwordHasher(newPassword);
    const tokens = issueSessionTokens(user, env);
    await user.save();
    return { tokens };
  }

  return {
    registerStudent,
    registerOrganization,
    verifyEmail,
    resendOtp,
    login,
    refreshTokens,
    logout,
    getCurrentUser,
    forgotPassword,
    verifyResetOtp,
    resetPassword,
    googleLogin,
    changePassword,
  };
}

export const authService = createAuthService();
