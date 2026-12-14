import { z } from 'zod';
import { INTERNSHIP_STATUS } from '../constants/internshipStatus.js';
import { ORGANIZATION_STATUS } from '../constants/organizationStatus.js';
import { ORGANIZATION_STATUSES } from '../models/Organization.js';
import { REPORT_STATUSES, REPORT_TARGET_TYPES } from '../models/Report.js';
import { STUDENT_APPROVAL_STATUS } from '../models/StudentProfile.js';
import { ACCOUNT_STATUSES } from '../models/User.js';
import {
  objectIdSchema,
  paginationFields,
  queryBooleanSchema,
} from './common.validator.js';

const ADMIN_ORG_REVIEW_STATUSES = [
  ORGANIZATION_STATUS.APPROVED,
  ORGANIZATION_STATUS.REJECTED,
  ORGANIZATION_STATUSES.BLOCKED,
];

const ADMIN_INTERNSHIP_MODERATION_STATUSES = [
  INTERNSHIP_STATUS.PUBLISHED,
  INTERNSHIP_STATUS.REJECTED,
  INTERNSHIP_STATUS.PAUSED,
  INTERNSHIP_STATUS.CLOSED,
];

const ADMIN_REPORT_RESOLUTION_STATUSES = [
  REPORT_STATUSES.REVIEWED,
  REPORT_STATUSES.RESOLVED,
  REPORT_STATUSES.DISMISSED,
];

export const adminIdParamSchema = z.object({
  params: z
    .object({
      id: objectIdSchema,
    })
    .strict(),
});

export const listAdminStudentsSchema = z.object({
  query: z
    .object({
      ...paginationFields,
      search: z.string().trim().max(100, 'Search query cannot exceed 100 characters').optional(),
      accountStatus: z.enum(Object.values(ACCOUNT_STATUSES)).optional(),
      approvalStatus: z.enum(Object.values(STUDENT_APPROVAL_STATUS)).optional(),
      isEmailVerified: queryBooleanSchema.optional(),
    })
    .strict(),
});

export const updateAdminStudentStatusSchema = z.object({
  params: z
    .object({
      id: objectIdSchema,
    })
    .strict(),
  body: z
    .object({
      accountStatus: z.enum(Object.values(ACCOUNT_STATUSES)).optional(),
      approvalStatus: z
        .enum([STUDENT_APPROVAL_STATUS.APPROVED, STUDENT_APPROVAL_STATUS.REJECTED])
        .optional(),
      status: z
        .enum([
          ...Object.values(ACCOUNT_STATUSES),
          STUDENT_APPROVAL_STATUS.APPROVED,
          STUDENT_APPROVAL_STATUS.REJECTED,
        ])
        .optional(),
      reason: z.string().trim().max(500, 'Reason cannot exceed 500 characters').optional(),
      rejectionReason: z
        .string()
        .trim()
        .max(500, 'Rejection reason cannot exceed 500 characters')
        .optional(),
    })
    .strict()
    .refine((data) => Boolean(data.accountStatus || data.approvalStatus || data.status), {
      message: 'accountStatus or approvalStatus is required',
      path: ['accountStatus'],
    }),
});

export const listAdminApplicationsSchema = z.object({
  query: z
    .object({
      ...paginationFields,
      status: z.enum(['applied', 'shortlisted', 'rejected', 'selected']).optional(),
      search: z.string().trim().max(100, 'Search query cannot exceed 100 characters').optional(),
    })
    .strict(),
});

export const updateAdminOrganizationStatusSchema = z.object({
  params: z
    .object({
      id: objectIdSchema,
    })
    .strict(),
  body: z
    .object({
      status: z.enum(Object.values(ORGANIZATION_STATUSES)),
      rejectionReason: z
        .string()
        .trim()
        .max(500, 'Rejection reason cannot exceed 500 characters')
        .nullable()
        .optional(),
      reason: z
        .string()
        .trim()
        .max(500, 'Reason cannot exceed 500 characters')
        .nullable()
        .optional(),
    })
    .strict()
    .superRefine((data, ctx) => {
      const resolvedReason = (data.rejectionReason ?? data.reason ?? '').trim();
      if (data.status === ORGANIZATION_STATUS.REJECTED && !resolvedReason) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['rejectionReason'],
          message: 'Rejection reason is required when rejecting an organization',
        });
      }
    }),
});

export const listAdminUsersSchema = z.object({
  query: z
    .object({
      ...paginationFields,
      search: z.string().trim().max(100, 'Search query cannot exceed 100 characters').optional(),
      accountStatus: z.enum(Object.values(ACCOUNT_STATUSES)).optional(),
      isEmailVerified: queryBooleanSchema.optional(),
    })
    .strict(),
});

export const toggleUserBlockSchema = z.object({
  params: z
    .object({
      userId: objectIdSchema,
    })
    .strict(),
  body: z
    .object({
      accountStatus: z.enum(Object.values(ACCOUNT_STATUSES)),
      reason: z.string().trim().max(500, 'Reason cannot exceed 500 characters').optional(),
    })
    .strict(),
});

export const listAdminOrganizationsSchema = z.object({
  query: z
    .object({
      ...paginationFields,
      status: z.enum(Object.values(ORGANIZATION_STATUSES)).optional(),
      search: z.string().trim().max(100, 'Search query cannot exceed 100 characters').optional(),
    })
    .strict(),
});

export const reviewOrganizationSchema = z.object({
  params: z
    .object({
      orgId: objectIdSchema,
    })
    .strict(),
  body: z
    .object({
      status: z.enum(ADMIN_ORG_REVIEW_STATUSES),
      rejectionReason: z
        .string()
        .trim()
        .max(500, 'Rejection reason cannot exceed 500 characters')
        .nullable()
        .optional(),
    })
    .strict()
    .superRefine((data, ctx) => {
      if (data.status === ORGANIZATION_STATUS.REJECTED && !data.rejectionReason) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['rejectionReason'],
          message: 'Rejection reason is required when rejecting an organization',
        });
      }
    }),
});

export const listAdminInternshipsSchema = z.object({
  query: z
    .object({
      ...paginationFields,
      status: z.enum(Object.values(INTERNSHIP_STATUS)).optional(),
      category: z.string().trim().max(100, 'Category cannot exceed 100 characters').optional(),
      organizationId: objectIdSchema.optional(),
      search: z.string().trim().max(100, 'Search query cannot exceed 100 characters').optional(),
      sort: z.enum(['newest', 'oldest']).optional(),
    })
    .strict(),
});

export const updateAdminInternshipStatusSchema = z.object({
  params: z
    .object({
      id: objectIdSchema,
    })
    .strict(),
  body: z
    .object({
      status: z.enum(ADMIN_INTERNSHIP_MODERATION_STATUSES),
      rejectionReason: z
        .string()
        .trim()
        .max(500, 'Rejection reason cannot exceed 500 characters')
        .nullable()
        .optional(),
      reason: z
        .string()
        .trim()
        .max(500, 'Reason cannot exceed 500 characters')
        .nullable()
        .optional(),
    })
    .strict()
    .superRefine((data, ctx) => {
      const resolvedReason = (data.rejectionReason ?? data.reason ?? '').trim();
      if (data.status === INTERNSHIP_STATUS.REJECTED && !resolvedReason) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['rejectionReason'],
          message: 'Rejection reason is required when rejecting an internship',
        });
      }
    }),
});

export const moderateInternshipSchema = z.object({
  params: z
    .object({
      internshipId: objectIdSchema,
    })
    .strict(),
  body: z
    .object({
      status: z.enum(ADMIN_INTERNSHIP_MODERATION_STATUSES),
      rejectionReason: z
        .string()
        .trim()
        .max(500, 'Rejection reason cannot exceed 500 characters')
        .nullable()
        .optional(),
    })
    .strict()
    .superRefine((data, ctx) => {
      if (data.status === INTERNSHIP_STATUS.REJECTED && !data.rejectionReason) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['rejectionReason'],
          message: 'Rejection reason is required when rejecting an internship',
        });
      }
    }),
});

export const listAdminReportsSchema = z.object({
  query: z
    .object({
      ...paginationFields,
      status: z.enum(Object.values(REPORT_STATUSES)).optional(),
      targetType: z.enum(Object.values(REPORT_TARGET_TYPES)).optional(),
      search: z.string().trim().max(100, 'Search query cannot exceed 100 characters').optional(),
    })
    .strict(),
});

export const updateAdminReportStatusSchema = z.object({
  params: z
    .object({
      id: objectIdSchema,
    })
    .strict(),
  body: z
    .object({
      status: z.enum(Object.values(REPORT_STATUSES)),
      resolutionNote: z
        .string()
        .trim()
        .max(500, 'Resolution note cannot exceed 500 characters')
        .nullable()
        .optional(),
      resolutionNotes: z
        .string()
        .trim()
        .max(500, 'Resolution notes cannot exceed 500 characters')
        .nullable()
        .optional(),
    })
    .strict(),
});

export const updateAllowedPlatformSettingSchema = z.object({
  body: z
    .object({
      studentRegistrationOpen: z.boolean(),
    })
    .strict(),
});

export const resolveReportSchema = z.object({
  params: z
    .object({
      reportId: objectIdSchema,
    })
    .strict(),
  body: z
    .object({
      status: z.enum(ADMIN_REPORT_RESOLUTION_STATUSES),
      resolutionNote: z
        .string()
        .trim()
        .max(500, 'Resolution note cannot exceed 500 characters')
        .nullable()
        .optional(),
    })
    .strict(),
});

export const updatePlatformSettingsSchema = z.object({
  body: z
    .object({
      key: z
        .string()
        .trim()
        .min(1, 'Setting key is required')
        .max(100, 'Setting key cannot exceed 100 characters'),
      value: z.union([
        z.string(),
        z.number(),
        z.boolean(),
        z.record(z.unknown()),
        z.array(z.unknown()),
      ]),
      description: z
        .string()
        .trim()
        .max(500, 'Description cannot exceed 500 characters')
        .optional(),
      isPublic: z.boolean().optional(),
    })
    .strict(),
});

export const listAuditLogsSchema = z.object({
  query: z
    .object({
      ...paginationFields,
      action: z.string().trim().max(100, 'Action filter cannot exceed 100 characters').optional(),
      targetType: z
        .string()
        .trim()
        .max(100, 'Target type filter cannot exceed 100 characters')
        .optional(),
      adminId: objectIdSchema.optional(),
    })
    .strict(),
});
