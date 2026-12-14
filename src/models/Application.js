import mongoose from 'mongoose';
import { APPLICATION_STATUS } from '../constants/applicationStatus.js';

const HTTP_URL_REGEX = /^https?:\/\/.+/i;

const applicationSchema = new mongoose.Schema(
  {
    internship: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Internship',
      required: [true, 'Internship reference is required'],
    },
    student: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Student reference is required'],
    },
    organization: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      required: [true, 'Organization reference is required'],
    },
    coverNote: {
      type: String,
      trim: true,
      default: '',
      maxlength: [3000, 'Cover note cannot exceed 3000 characters'],
    },
    resumeUrl: {
      type: String,
      required: [true, 'Resume URL is required'],
      trim: true,
      validate: {
        validator(value) {
          return HTTP_URL_REGEX.test(value);
        },
        message: 'Resume URL must be a valid http or https URL',
      },
    },
    status: {
      type: String,
      enum: Object.values(APPLICATION_STATUS),
      required: true,
      default: APPLICATION_STATUS.APPLIED,
    },
    statusUpdatedAt: {
      type: Date,
      default: null,
    },
    statusUpdatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

applicationSchema.index({ internship: 1, student: 1 }, { unique: true });
applicationSchema.index({ student: 1, status: 1, createdAt: -1 });
applicationSchema.index({ organization: 1, status: 1, createdAt: -1 });

export const Application = mongoose.model('Application', applicationSchema);
