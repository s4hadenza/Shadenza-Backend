import { z } from 'zod';
import { INTERNSHIP_STATUS } from '../constants/internshipStatus.js';
import { WORK_MODES } from '../models/Internship.js';
import {
  objectIdSchema,
  paginationFields,
  queryBooleanSchema,
} from './common.validator.js';

const ORG_CREATABLE_STATUSES = [
  INTERNSHIP_STATUS.DRAFT,
  INTERNSHIP_STATUS.PENDING_REVIEW,
  INTERNSHIP_STATUS.PUBLISHED,
];

const ORG_UPDATABLE_STATUSES = [
  INTERNSHIP_STATUS.DRAFT,
  INTERNSHIP_STATUS.PENDING_REVIEW,
  INTERNSHIP_STATUS.PUBLISHED,
  INTERNSHIP_STATUS.PAUSED,
  INTERNSHIP_STATUS.CLOSED,
];

const stipendInputSchema = z
  .object({
    isPaid: z.boolean().default(false),
    amount: z
      .number()
      .min(0, 'Stipend amount cannot be negative')
      .max(1000000, 'Stipend amount is too high')
      .default(0),
    currency: z
      .string()
      .trim()
      .toUpperCase()
      .min(1, 'Currency code is required')
      .max(10, 'Currency code cannot exceed 10 characters')
      .default('USD'),
  })
  .strict();

const stringListItemSchema = z
  .string()
  .trim()
  .min(1, 'List item cannot be empty')
  .max(500, 'List item cannot exceed 500 characters');

const skillItemSchema = z
  .string()
  .trim()
  .min(1, 'Skill cannot be empty')
  .max(50, 'Skill cannot exceed 50 characters');

const futureDateSchema = z.coerce
  .date({ invalid_type_error: 'Application deadline must be a valid date' })
  .refine((date) => date.getTime() > Date.now(), {
    message: 'Application deadline must be in the future',
  });

export const listInternshipsSchema = z.object({
  query: z
    .object({
      ...paginationFields,
      search: z.string().trim().max(100, 'Search query cannot exceed 100 characters').optional(),
      category: z.string().trim().max(100, 'Category cannot exceed 100 characters').optional(),
      workMode: z.enum(Object.values(WORK_MODES)).optional(),
      location: z.string().trim().max(150, 'Location cannot exceed 150 characters').optional(),
      isPaid: queryBooleanSchema.optional(),
      minStipend: z.coerce.number().min(0, 'minStipend cannot be negative').optional(),
      maxStipend: z.coerce.number().min(0, 'maxStipend cannot be negative').optional(),
      durationMonths: z.coerce
        .number()
        .int('durationMonths must be a whole number')
        .min(1)
        .max(24)
        .optional(),
      skills: z
        .union([
          z.string().trim().min(1).max(200),
          z.array(skillItemSchema).max(20),
        ])
        .optional(),
      sort: z.enum(['newest', 'oldest', 'deadline']).optional(),
    })
    .strict(),
});

export const listMyInternshipsSchema = z.object({
  query: z
    .object({
      ...paginationFields,
      status: z.enum(Object.values(INTERNSHIP_STATUS)).optional(),
      search: z.string().trim().max(100, 'Search query cannot exceed 100 characters').optional(),
    })
    .strict(),
});

export const internshipIdParamSchema = z.object({
  params: z
    .object({
      id: objectIdSchema,
    })
    .strict(),
});

export const createInternshipSchema = z.object({
  body: z
    .object({
      title: z
        .string()
        .trim()
        .min(3, 'Title must be at least 3 characters')
        .max(150, 'Title cannot exceed 150 characters'),
      description: z
        .string()
        .trim()
        .min(10, 'Description must be at least 10 characters')
        .max(5000, 'Description cannot exceed 5000 characters'),
      responsibilities: z.array(stringListItemSchema).max(30).optional().default([]),
      requirements: z.array(stringListItemSchema).max(30).optional().default([]),
      skills: z.array(skillItemSchema).max(30).optional().default([]),
      category: z
        .string()
        .trim()
        .min(2, 'Category must be at least 2 characters')
        .max(100, 'Category cannot exceed 100 characters'),
      workMode: z.enum(Object.values(WORK_MODES)),
      location: z
        .string()
        .trim()
        .max(150, 'Location cannot exceed 150 characters')
        .optional()
        .default(''),
      durationMonths: z
        .number()
        .int('Duration must be a whole number of months')
        .min(1, 'Duration must be at least 1 month')
        .max(24, 'Duration cannot exceed 24 months'),
      stipend: stipendInputSchema.optional(),
      openings: z
        .number()
        .int('Openings must be a whole number')
        .min(1, 'Openings must be at least 1')
        .max(1000, 'Openings cannot exceed 1000')
        .optional()
        .default(1),
      applicationDeadline: futureDateSchema,
      status: z.enum(ORG_CREATABLE_STATUSES).optional().default(INTERNSHIP_STATUS.PUBLISHED),
    })
    .strict(),
});

export const updateInternshipSchema = z.object({
  params: z
    .object({
      id: objectIdSchema,
    })
    .strict(),
  body: z
    .object({
      title: z
        .string()
        .trim()
        .min(3, 'Title must be at least 3 characters')
        .max(150, 'Title cannot exceed 150 characters')
        .optional(),
      description: z
        .string()
        .trim()
        .min(10, 'Description must be at least 10 characters')
        .max(5000, 'Description cannot exceed 5000 characters')
        .optional(),
      responsibilities: z.array(stringListItemSchema).max(30).optional(),
      requirements: z.array(stringListItemSchema).max(30).optional(),
      skills: z.array(skillItemSchema).max(30).optional(),
      category: z
        .string()
        .trim()
        .min(2, 'Category must be at least 2 characters')
        .max(100, 'Category cannot exceed 100 characters')
        .optional(),
      workMode: z.enum(Object.values(WORK_MODES)).optional(),
      location: z.string().trim().max(150, 'Location cannot exceed 150 characters').optional(),
      durationMonths: z
        .number()
        .int('Duration must be a whole number of months')
        .min(1, 'Duration must be at least 1 month')
        .max(24, 'Duration cannot exceed 24 months')
        .optional(),
      stipend: stipendInputSchema.partial().strict().optional(),
      openings: z
        .number()
        .int('Openings must be a whole number')
        .min(1, 'Openings must be at least 1')
        .max(1000, 'Openings cannot exceed 1000')
        .optional(),
      applicationDeadline: futureDateSchema.optional(),
      status: z.enum(ORG_UPDATABLE_STATUSES).optional(),
    })
    .strict()
    .refine((data) => Object.keys(data).length > 0, {
      message: 'At least one internship field must be provided to update',
    }),
});

export const updateInternshipStatusSchema = z.object({
  params: z
    .object({
      id: objectIdSchema,
    })
    .strict(),
  body: z
    .object({
      status: z.enum(ORG_UPDATABLE_STATUSES),
    })
    .strict(),
});
