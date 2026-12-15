import mongoose from 'mongoose';

export const STUDENT_APPROVAL_STATUS = Object.freeze({
  PENDING: 'pending',
  APPROVED: 'approved',
  REJECTED: 'rejected',
});

const HTTP_URL_REGEX = /^https?:\/\/.+/i;
const PHONE_REGEX = /^[+\d\s()-]{7,20}$/;

function validateOptionalHttpUrl(value) {
  return !value || HTTP_URL_REGEX.test(value);
}

const studentProfileSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'User reference is required'],
      unique: true,
    },
    headline: {
      type: String,
      trim: true,
      default: '',
      maxlength: [160, 'Headline cannot exceed 160 characters'],
    },
    bio: {
      type: String,
      trim: true,
      default: '',
      maxlength: [2000, 'Bio cannot exceed 2000 characters'],
    },
    university: {
      type: String,
      trim: true,
      default: '',
      maxlength: [150, 'University cannot exceed 150 characters'],
    },
    degree: {
      type: String,
      trim: true,
      default: '',
      maxlength: [150, 'Degree cannot exceed 150 characters'],
    },
    graduationYear: {
      type: Number,
      default: null,
      min: [1950, 'Graduation year must be 1950 or later'],
      max: [2100, 'Graduation year cannot exceed 2100'],
      validate: {
        validator(value) {
          return value === null || value === undefined || Number.isInteger(value);
        },
        message: 'Graduation year must be a whole number',
      },
    },
    skills: {
      type: [String],
      default: [],
      set(values) {
        if (!Array.isArray(values)) return [];
        return [...new Set(values.map((item) => String(item).trim()).filter(Boolean))];
      },
      validate: {
        validator(values) {
          return values.length <= 50;
        },
        message: 'Skills cannot exceed 50 items',
      },
    },
    interests: {
      type: [String],
      default: [],
      set(values) {
        if (!Array.isArray(values)) return [];
        return [...new Set(values.map((item) => String(item).trim()).filter(Boolean))];
      },
      validate: {
        validator(values) {
          return values.length <= 50;
        },
        message: 'Interests cannot exceed 50 items',
      },
    },
    availability: {
      type: String,
      trim: true,
      default: '',
      maxlength: [100, 'Availability cannot exceed 100 characters'],
    },
    resumeUrl: {
      type: String,
      trim: true,
      default: null,
      validate: {
        validator: validateOptionalHttpUrl,
        message: 'Resume URL must be a valid http or https URL',
      },
    },
    resumePublicId: {
      type: String,
      trim: true,
      default: null,
      select: false,
    },
    portfolioUrl: {
      type: String,
      trim: true,
      default: null,
      validate: {
        validator: validateOptionalHttpUrl,
        message: 'Portfolio URL must be a valid http or https URL',
      },
    },
    linkedinUrl: {
      type: String,
      trim: true,
      default: null,
      validate: {
        validator: validateOptionalHttpUrl,
        message: 'LinkedIn URL must be a valid http or https URL',
      },
    },
    githubUrl: {
      type: String,
      trim: true,
      default: null,
      validate: {
        validator: validateOptionalHttpUrl,
        message: 'GitHub URL must be a valid http or https URL',
      },
    },
    location: {
      type: String,
      trim: true,
      default: '',
      maxlength: [150, 'Location cannot exceed 150 characters'],
    },
    phone: {
      type: String,
      trim: true,
      default: null,
      validate: {
        validator(value) {
          return !value || PHONE_REGEX.test(value);
        },
        message: 'Phone must be a valid phone number',
      },
    },
    status: {
      type: String,
      enum: Object.values(STUDENT_APPROVAL_STATUS),
      required: true,
      default: STUDENT_APPROVAL_STATUS.APPROVED,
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
        delete ret.resumePublicId;
        return ret;
      },
    },
  }
);

studentProfileSchema.index({ university: 1 });
studentProfileSchema.index({ skills: 1 });
studentProfileSchema.index({ graduationYear: 1 });

export const StudentProfile = mongoose.model('StudentProfile', studentProfileSchema);
