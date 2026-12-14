import { z } from 'zod';

export const OBJECT_ID_REGEX = /^[0-9a-fA-F]{24}$/;
export const HTTP_URL_REGEX = /^https?:\/\/.+/i;
export const PHONE_REGEX = /^[+\d\s()-]{7,20}$/;
export const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const OTP_REGEX = /^\d{6}$/;

export const objectIdSchema = z
  .string()
  .trim()
  .regex(OBJECT_ID_REGEX, 'Invalid MongoDB ObjectId');

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email('Invalid email address')
  .max(254, 'Email cannot exceed 254 characters');

export const passwordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(128, 'Password cannot exceed 128 characters')
  .regex(/[a-z]/, 'Password must contain at least one lowercase letter')
  .regex(/[A-Z]/, 'Password must contain at least one uppercase letter')
  .regex(/\d/, 'Password must contain at least one number');

export const otpSchema = z
  .string()
  .trim()
  .regex(OTP_REGEX, 'OTP must be a 6-digit code');

export const httpUrlSchema = z
  .string()
  .trim()
  .url('Must be a valid URL')
  .regex(HTTP_URL_REGEX, 'URL must use http or https protocol');

export const nullableHttpUrlSchema = z
  .preprocess((val) => (val === '' ? null : val), httpUrlSchema.nullable())
  .optional();

export const phoneSchema = z
  .string()
  .trim()
  .regex(PHONE_REGEX, 'Phone must be a valid phone number');

export const nullablePhoneSchema = z
  .preprocess((val) => (val === '' ? null : val), phoneSchema.nullable())
  .optional();

export const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(SLUG_REGEX, 'Slug must contain only lowercase letters, numbers, and hyphens')
  .max(160, 'Slug cannot exceed 160 characters');

export const queryBooleanSchema = z.preprocess((val) => {
  if (val === 'true' || val === true) return true;
  if (val === 'false' || val === false) return false;
  return val;
}, z.boolean());

export const paginationFields = {
  page: z.coerce.number().int().min(1, 'Page must be at least 1').default(1),
  limit: z.coerce
    .number()
    .int()
    .min(1, 'Limit must be at least 1')
    .max(50, 'Limit cannot exceed 50')
    .default(10),
};
