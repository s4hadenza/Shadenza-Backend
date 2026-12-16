import { z } from 'zod';
import { PUBLIC_SIGNUP_ROLES, ROLES } from '../constants/roles.js';
import {
  emailSchema,
  nullableHttpUrlSchema,
  nullablePhoneSchema,
  otpSchema,
  passwordSchema,
  slugSchema,
} from './common.validator.js';

const fullNameSchema = z
  .string()
  .trim()
  .min(2, 'Full name must be at least 2 characters')
  .max(100, 'Full name cannot exceed 100 characters');

/**
 * Public student registration schema.
 * Rejects admin/organization roles and any protected user fields.
 */
export const registerStudentSchema = z.object({
  body: z
    .object({
      fullName: fullNameSchema,
      email: emailSchema,
      password: passwordSchema,
      role: z.literal(ROLES.STUDENT).optional(),
    })
    .strict(),
});

/**
 * Public organization registration schema.
 * Rejects admin/student roles and any protected organization/user fields.
 */
export const registerOrganizationSchema = z.object({
  body: z
    .object({
      fullName: fullNameSchema,
      email: emailSchema,
      password: passwordSchema,
      organizationName: z
        .string()
        .trim()
        .min(2, 'Organization name must be at least 2 characters')
        .max(150, 'Organization name cannot exceed 150 characters'),
      slug: slugSchema.optional(),
      industry: z.string().trim().max(100, 'Industry cannot exceed 100 characters').optional(),
      location: z.string().trim().max(150, 'Location cannot exceed 150 characters').optional(),
      website: nullableHttpUrlSchema,
      contactPhone: nullablePhoneSchema,
      role: z.literal(ROLES.ORGANIZATION).optional(),
    })
    .strict(),
});

/**
 * Unified public signup schema allowing only PUBLIC_SIGNUP_ROLES (student | organization).
 */
export const registerSchema = z.object({
  body: z
    .object({
      fullName: fullNameSchema,
      email: emailSchema,
      password: passwordSchema,
      role: z.enum(PUBLIC_SIGNUP_ROLES).default(ROLES.STUDENT),
      organizationName: z
        .string()
        .trim()
        .min(2, 'Organization name must be at least 2 characters')
        .max(150, 'Organization name cannot exceed 150 characters')
        .optional(),
    })
    .strict()
    .superRefine((data, ctx) => {
      if (data.role === ROLES.ORGANIZATION && !data.organizationName) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['organizationName'],
          message: 'Organization name is required when registering as an organization',
        });
      }
    }),
});

export const loginSchema = z.object({
  body: z
    .object({
      email: emailSchema,
      password: z
        .string()
        .min(1, 'Password is required')
        .max(128, 'Password cannot exceed 128 characters'),
    })
    .strict(),
});

export const googleAuthSchema = z.object({
  body: z
    .object({
      idToken: z.string().trim().min(1, 'Google ID token cannot be empty').optional(),
      accessToken: z.string().trim().min(1, 'Google access token cannot be empty').optional(),
      role: z.enum(PUBLIC_SIGNUP_ROLES).optional(),
    })
    .strict()
    .refine((data) => Boolean(data.idToken || data.accessToken), {
      message: 'Google ID token or access token is required',
      path: ['idToken'],
    }),
});

export const verifyEmailSchema = z.object({
  body: z
    .object({
      email: emailSchema,
      otp: otpSchema,
    })
    .strict(),
});

export const resendOtpSchema = z.object({
  body: z
    .object({
      email: emailSchema,
    })
    .strict(),
});

export const forgotPasswordSchema = z.object({
  body: z
    .object({
      email: emailSchema,
    })
    .strict(),
});

export const verifyResetOtpSchema = z.object({
  body: z
    .object({
      email: emailSchema,
      otp: otpSchema,
    })
    .strict(),
});

export const resetPasswordSchema = z.object({
  body: z
    .object({
      email: emailSchema.optional(),
      token: z.string().trim().min(1, 'Reset token cannot be empty').max(256).optional(),
      resetToken: z.string().trim().min(1, 'Reset token cannot be empty').max(256).optional(),
      otp: otpSchema.optional(),
      newPassword: passwordSchema,
    })
    .strict()
    .refine((data) => Boolean(data.token || data.resetToken || (data.email && data.otp)), {
      message: 'Either reset token or email with 6-digit OTP is required',
      path: ['token'],
    }),
});

export const refreshTokenSchema = z.object({
  body: z
    .object({
      refreshToken: z.string().trim().min(10).max(2048).optional(),
    })
    .strict()
    .optional(),
});

export const changePasswordSchema = z.object({
  body: z
    .object({
      currentPassword: z
        .string()
        .min(1, 'Current password is required')
        .max(128, 'Current password cannot exceed 128 characters'),
      newPassword: passwordSchema,
    })
    .strict(),
});
