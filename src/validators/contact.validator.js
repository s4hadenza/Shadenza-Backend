import { z } from 'zod';
import { emailSchema, nullablePhoneSchema } from './common.validator.js';

const nameTextSchema = z
  .string()
  .trim()
  .min(2, 'Full name must be at least 2 characters')
  .max(120, 'Full name cannot exceed 120 characters');

const inquiryTypeTextSchema = z
  .string()
  .trim()
  .min(2, 'Enquiry type must be at least 2 characters')
  .max(150, 'Enquiry type cannot exceed 150 characters');

const optionalOrgTextSchema = z
  .string()
  .trim()
  .max(150, 'Organization name cannot exceed 150 characters')
  .optional();

/**
 * Validates public contact / collaboration inquiry payloads.
 * Supports both `fullName`/`name`, `workEmail`/`email`, and `enquiryType`/`inquiryType`/`subject`.
 */
export const submitContactInquirySchema = z.object({
  body: z
    .object({
      fullName: nameTextSchema.optional(),
      name: nameTextSchema.optional(),
      workEmail: emailSchema.optional(),
      email: emailSchema.optional(),
      enquiryType: inquiryTypeTextSchema.optional(),
      inquiryType: inquiryTypeTextSchema.optional(),
      subject: inquiryTypeTextSchema.optional(),
      organizationName: optionalOrgTextSchema,
      company: optionalOrgTextSchema,
      phone: nullablePhoneSchema,
      message: z
        .string()
        .trim()
        .min(5, 'Message must be at least 5 characters')
        .max(3000, 'Message cannot exceed 3000 characters'),
    })
    .strict()
    .superRefine((data, ctx) => {
      if (!data.fullName && !data.name) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['fullName'],
          message: 'Full name is required',
        });
      }
      if (!data.workEmail && !data.email) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['email'],
          message: 'Email address is required',
        });
      }
    }),
});
