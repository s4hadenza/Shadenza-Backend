import { z } from 'zod';
import {
  emailSchema,
  nullableHttpUrlSchema,
  nullablePhoneSchema,
  objectIdSchema,
} from './common.validator.js';

const nullableContactEmailSchema = z
  .preprocess((val) => (val === '' ? null : val), emailSchema.nullable())
  .optional();

export const updateOrganizationProfileSchema = z.object({
  body: z
    .object({
      organizationName: z
        .string()
        .trim()
        .min(2, 'Organization name must be at least 2 characters')
        .max(150, 'Organization name cannot exceed 150 characters')
        .optional(),
      description: z
        .string()
        .trim()
        .max(2000, 'Description cannot exceed 2000 characters')
        .optional(),
      about: z
        .string()
        .trim()
        .max(2000, 'About cannot exceed 2000 characters')
        .optional(),
      website: nullableHttpUrlSchema,
      industry: z.string().trim().max(100, 'Industry cannot exceed 100 characters').optional(),
      orgType: z.string().trim().max(100, 'Organization type cannot exceed 100 characters').optional(),
      companySize: z
        .string()
        .trim()
        .max(50, 'Company size cannot exceed 50 characters')
        .optional(),
      location: z.string().trim().max(150, 'Location cannot exceed 150 characters').optional(),
      logoUrl: nullableHttpUrlSchema,
      verificationDocUrl: nullableHttpUrlSchema,
      contactEmail: nullableContactEmailSchema,
      workEmail: nullableContactEmailSchema,
      contactPhone: nullablePhoneSchema,
      phone: nullablePhoneSchema,
    })
    .strict()
    .refine((data) => Object.keys(data).length > 0, {
      message: 'At least one organization field must be provided to update',
    }),
});

export const organizationIdParamSchema = z.object({
  params: z
    .object({
      id: objectIdSchema,
    })
    .strict(),
});
