import { z } from 'zod';
import { REPORT_STATUSES, REPORT_TARGET_TYPES } from '../models/Report.js';
import { objectIdSchema } from './common.validator.js';

const REPORT_RESOLUTION_STATUSES = [
  REPORT_STATUSES.REVIEWED,
  REPORT_STATUSES.RESOLVED,
  REPORT_STATUSES.DISMISSED,
];

export const createReportSchema = z.object({
  body: z
    .object({
      targetType: z.enum(Object.values(REPORT_TARGET_TYPES)),
      targetId: objectIdSchema,
      reason: z
        .string()
        .trim()
        .min(3, 'Report reason must be at least 3 characters')
        .max(200, 'Reason cannot exceed 200 characters'),
      description: z
        .string()
        .trim()
        .max(2000, 'Description cannot exceed 2000 characters')
        .optional()
        .default(''),
    })
    .strict(),
});

export const updateReportStatusSchema = z.object({
  params: z
    .object({
      reportId: objectIdSchema,
    })
    .strict(),
  body: z
    .object({
      status: z.enum(REPORT_RESOLUTION_STATUSES),
      resolutionNote: z
        .string()
        .trim()
        .max(500, 'Resolution note cannot exceed 500 characters')
        .nullable()
        .optional(),
    })
    .strict(),
});
