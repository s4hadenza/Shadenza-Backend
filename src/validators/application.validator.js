import { z } from 'zod';
import { APPLICATION_STATUS } from '../constants/applicationStatus.js';
import {
  httpUrlSchema,
  objectIdSchema,
  paginationFields,
} from './common.validator.js';

const ORG_REVIEW_APPLICATION_STATUSES = [
  APPLICATION_STATUS.SHORTLISTED,
  APPLICATION_STATUS.REJECTED,
  APPLICATION_STATUS.SELECTED,
];

export const createApplicationSchema = z.object({
  params: z
    .object({
      internshipId: objectIdSchema,
    })
    .strict(),
  body: z
    .object({
      coverNote: z
        .string()
        .trim()
        .max(3000, 'Cover note cannot exceed 3000 characters')
        .optional()
        .default(''),
      resumeUrl: httpUrlSchema,
    })
    .strict(),
});

export const listMyApplicationsSchema = z.object({
  query: z
    .object({
      ...paginationFields,
      status: z.enum(Object.values(APPLICATION_STATUS)).optional(),
    })
    .strict(),
});

export const listInternshipApplicationsSchema = z.object({
  params: z
    .object({
      internshipId: objectIdSchema,
    })
    .strict(),
  query: z
    .object({
      ...paginationFields,
      status: z.enum(Object.values(APPLICATION_STATUS)).optional(),
    })
    .strict(),
});

export const updateApplicationStatusSchema = z.object({
  params: z
    .object({
      applicationId: objectIdSchema,
    })
    .strict(),
  body: z
    .object({
      status: z.enum(ORG_REVIEW_APPLICATION_STATUSES),
    })
    .strict(),
});

export const submitApplicationBodySchema = z.object({
  body: z
    .object({
      internshipId: objectIdSchema,
      coverNote: z
        .string()
        .trim()
        .max(3000, 'Cover note cannot exceed 3000 characters')
        .optional()
        .default(''),
      resumeUrl: httpUrlSchema.optional(),
    })
    .strict(),
});

export const applicationIdParamSchema = z.object({
  params: z
    .object({
      id: objectIdSchema,
    })
    .strict(),
});

export const listOrganizationApplicationsSchema = z.object({
  query: z
    .object({
      ...paginationFields,
      status: z.enum(Object.values(APPLICATION_STATUS)).optional(),
      internshipId: objectIdSchema.optional(),
    })
    .strict(),
});

export const updateOrganizationApplicationStatusSchema = z.object({
  params: z
    .object({
      id: objectIdSchema,
    })
    .strict(),
  body: z
    .object({
      status: z.enum(ORG_REVIEW_APPLICATION_STATUSES),
    })
    .strict(),
});
