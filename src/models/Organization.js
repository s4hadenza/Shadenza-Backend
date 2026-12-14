import mongoose from 'mongoose';
import { ORGANIZATION_STATUS } from '../constants/organizationStatus.js';

export const ORGANIZATION_STATUSES = Object.freeze({
  ...ORGANIZATION_STATUS,
  BLOCKED: ORGANIZATION_STATUS.BLOCKED ?? 'blocked',
});

const HTTP_URL_REGEX = /^https?:\/\/.+/i;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_REGEX = /^[+\d\s()-]{7,20}$/;
const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const organizationSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'User reference is required'],
      unique: true,
    },
    organizationName: {
      type: String,
      required: [true, 'Organization name is required'],
      trim: true,
      maxlength: [150, 'Organization name cannot exceed 150 characters'],
    },
    slug: {
      type: String,
      required: [true, 'Slug is required'],
      unique: true,
      lowercase: true,
      trim: true,
      match: [SLUG_REGEX, 'Slug must contain only lowercase letters, numbers, and hyphens'],
    },
    description: {
      type: String,
      trim: true,
      default: '',
      maxlength: [2000, 'Description cannot exceed 2000 characters'],
    },
    website: {
      type: String,
      trim: true,
      default: null,
      validate: {
        validator(value) {
          return !value || HTTP_URL_REGEX.test(value);
        },
        message: 'Website must be a valid http or https URL',
      },
    },
    industry: {
      type: String,
      trim: true,
      default: '',
      maxlength: [100, 'Industry cannot exceed 100 characters'],
    },
    orgType: {
      type: String,
      trim: true,
      default: '',
      maxlength: [100, 'Organization type cannot exceed 100 characters'],
    },
    companySize: {
      type: String,
      trim: true,
      default: '',
      maxlength: [50, 'Company size cannot exceed 50 characters'],
    },
    location: {
      type: String,
      trim: true,
      default: '',
      maxlength: [150, 'Location cannot exceed 150 characters'],
    },
    logoUrl: {
      type: String,
      trim: true,
      default: null,
      validate: {
        validator(value) {
          return !value || HTTP_URL_REGEX.test(value);
        },
        message: 'Logo URL must be a valid http or https URL',
      },
    },
    verificationDocUrl: {
      type: String,
      trim: true,
      default: null,
      validate: {
        validator(value) {
          return !value || HTTP_URL_REGEX.test(value);
        },
        message: 'Verification document URL must be a valid http or https URL',
      },
    },
    verificationDocPublicId: {
      type: String,
      trim: true,
      default: null,
      select: false,
    },
    contactEmail: {
      type: String,
      lowercase: true,
      trim: true,
      default: null,
      validate: {
        validator(value) {
          return !value || EMAIL_REGEX.test(value);
        },
        message: 'Contact email must be a valid email address',
      },
    },
    contactPhone: {
      type: String,
      trim: true,
      default: null,
      validate: {
        validator(value) {
          return !value || PHONE_REGEX.test(value);
        },
        message: 'Contact phone must be a valid phone number',
      },
    },
    status: {
      type: String,
      enum: Object.values(ORGANIZATION_STATUSES),
      required: true,
      default: ORGANIZATION_STATUSES.PENDING,
    },
    rejectionReason: {
      type: String,
      trim: true,
      default: null,
      maxlength: [500, 'Rejection reason cannot exceed 500 characters'],
    },
    approvedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret) {
        delete ret.verificationDocPublicId;
        return ret;
      },
    },
  }
);

organizationSchema.index({ status: 1, createdAt: -1 });

export const Organization = mongoose.model('Organization', organizationSchema);
