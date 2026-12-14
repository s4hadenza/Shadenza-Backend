import mongoose from 'mongoose';
import { INTERNSHIP_STATUS } from '../constants/internshipStatus.js';

export const WORK_MODES = Object.freeze({
  REMOTE: 'remote',
  ONSITE: 'onsite',
  HYBRID: 'hybrid',
});

const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function cleanStringArray(values) {
  if (!Array.isArray(values)) return [];
  return [...new Set(values.map((item) => String(item).trim()).filter(Boolean))];
}

const stipendSchema = new mongoose.Schema(
  {
    isPaid: {
      type: Boolean,
      default: false,
    },
    amount: {
      type: Number,
      default: 0,
      min: [0, 'Stipend amount cannot be negative'],
    },
    currency: {
      type: String,
      trim: true,
      uppercase: true,
      default: 'USD',
      maxlength: [10, 'Currency code cannot exceed 10 characters'],
    },
  },
  { _id: false }
);

const internshipSchema = new mongoose.Schema(
  {
    organization: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      required: [true, 'Organization reference is required'],
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Creator reference is required'],
    },
    title: {
      type: String,
      required: [true, 'Internship title is required'],
      trim: true,
      maxlength: [150, 'Title cannot exceed 150 characters'],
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
      required: [true, 'Description is required'],
      trim: true,
      maxlength: [5000, 'Description cannot exceed 5000 characters'],
    },
    responsibilities: {
      type: [String],
      default: [],
      set: cleanStringArray,
    },
    requirements: {
      type: [String],
      default: [],
      set: cleanStringArray,
    },
    skills: {
      type: [String],
      default: [],
      set: cleanStringArray,
    },
    category: {
      type: String,
      required: [true, 'Category is required'],
      trim: true,
      maxlength: [100, 'Category cannot exceed 100 characters'],
    },
    workMode: {
      type: String,
      enum: Object.values(WORK_MODES),
      required: [true, 'Work mode is required'],
    },
    location: {
      type: String,
      trim: true,
      default: '',
      maxlength: [150, 'Location cannot exceed 150 characters'],
    },
    durationMonths: {
      type: Number,
      required: [true, 'Duration in months is required'],
      min: [1, 'Duration must be at least 1 month'],
      max: [24, 'Duration cannot exceed 24 months'],
    },
    stipend: {
      type: stipendSchema,
      default: () => ({}),
    },
    openings: {
      type: Number,
      required: true,
      default: 1,
      min: [1, 'Openings must be at least 1'],
      max: [1000, 'Openings cannot exceed 1000'],
      validate: {
        validator(value) {
          return Number.isInteger(value);
        },
        message: 'Openings must be a whole number',
      },
    },
    applicationDeadline: {
      type: Date,
      required: [true, 'Application deadline is required'],
    },
    status: {
      type: String,
      enum: Object.values(INTERNSHIP_STATUS),
      required: true,
      default: INTERNSHIP_STATUS.DRAFT,
    },
    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    reviewedAt: {
      type: Date,
      default: null,
    },
    rejectionReason: {
      type: String,
      trim: true,
      default: null,
      maxlength: [500, 'Rejection reason cannot exceed 500 characters'],
    },
  },
  {
    timestamps: true,
  }
);

internshipSchema.index({ organization: 1, status: 1, createdAt: -1 });
internshipSchema.index({ status: 1, applicationDeadline: 1, createdAt: -1 });
internshipSchema.index({ status: 1, category: 1, workMode: 1 });
internshipSchema.index({ skills: 1 });

export const Internship = mongoose.model('Internship', internshipSchema);
