import { z } from 'zod';
import {
  nullableHttpUrlSchema,
  nullablePhoneSchema,
  objectIdSchema,
  paginationFields,
} from './common.validator.js';

export const updateStudentProfileSchema = z.object({
  body: z
    .object({
      headline: z.string().trim().max(160, 'Headline cannot exceed 160 characters').optional(),
      bio: z.string().trim().max(2000, 'Bio cannot exceed 2000 characters').optional(),
      university: z.string().trim().max(150, 'University cannot exceed 150 characters').optional(),
      degree: z.string().trim().max(150, 'Degree cannot exceed 150 characters').optional(),
      graduationYear: z
        .number()
        .int('Graduation year must be a whole number')
        .min(1950, 'Graduation year must be 1950 or later')
        .max(2100, 'Graduation year cannot exceed 2100')
        .nullable()
        .optional(),
      skills: z
        .array(z.string().trim().min(1, 'Skill cannot be empty').max(50, 'Skill cannot exceed 50 characters'))
        .max(50, 'Skills cannot exceed 50 items')
        .optional(),
      interests: z
        .array(
          z.string().trim().min(1, 'Interest cannot be empty').max(50, 'Interest cannot exceed 50 characters')
        )
        .max(50, 'Interests cannot exceed 50 items')
        .optional(),
      resumeUrl: nullableHttpUrlSchema,
      portfolioUrl: nullableHttpUrlSchema,
      linkedinUrl: nullableHttpUrlSchema,
      githubUrl: nullableHttpUrlSchema,
      location: z.string().trim().max(150, 'Location cannot exceed 150 characters').optional(),
      phone: nullablePhoneSchema,
      availability: z.string().trim().max(100, 'Availability cannot exceed 100 characters').optional(),
    })
    .strict()
    .refine((data) => Object.keys(data).length > 0, {
      message: 'At least one profile field must be provided to update',
    }),
});

export const listSavedInternshipsSchema = z.object({
  query: z
    .object({
      ...paginationFields,
    })
    .strict(),
});

export const savedInternshipParamSchema = z.object({
  params: z
    .object({
      internshipId: objectIdSchema,
    })
    .strict(),
});
