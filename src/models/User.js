import mongoose from 'mongoose';
import { ROLES } from '../constants/roles.js';

export const AUTH_PROVIDERS = Object.freeze({
  LOCAL: 'local',
  GOOGLE: 'google',
});

export const ACCOUNT_STATUSES = Object.freeze({
  ACTIVE: 'active',
  BLOCKED: 'blocked',
});

const userSchema = new mongoose.Schema(
  {
    fullName: {
      type: String,
      required: [true, 'Full name is required'],
      trim: true,
    },
    email: {
      type: String,
      required: [true, 'Email is required'],
      unique: true,
      lowercase: true,
      trim: true,
    },
    passwordHash: {
      type: String,
      select: false,
      default: null,
    },
    googleId: {
      type: String,
      trim: true,
      unique: true,
      sparse: true,
    },
    authProvider: {
      type: String,
      enum: Object.values(AUTH_PROVIDERS),
      required: true,
      default: AUTH_PROVIDERS.LOCAL,
    },
    role: {
      type: String,
      enum: Object.values(ROLES),
      required: true,
      default: ROLES.STUDENT,
    },
    isEmailVerified: {
      type: Boolean,
      default: false,
    },
    accountStatus: {
      type: String,
      enum: Object.values(ACCOUNT_STATUSES),
      required: true,
      default: ACCOUNT_STATUSES.ACTIVE,
    },
    emailVerificationOtpHash: {
      type: String,
      select: false,
      default: null,
    },
    emailVerificationOtpExpiresAt: {
      type: Date,
      select: false,
      default: null,
    },
    emailVerificationOtpAttempts: {
      type: Number,
      default: 0,
      min: 0,
      select: false,
    },
    emailVerificationOtpLastSentAt: {
      type: Date,
      default: null,
      select: false,
    },
    resetPasswordOtpHash: {
      type: String,
      select: false,
      default: null,
    },
    resetPasswordOtpExpiresAt: {
      type: Date,
      select: false,
      default: null,
    },
    resetPasswordOtpAttempts: {
      type: Number,
      default: 0,
      min: 0,
      select: false,
    },
    resetPasswordOtpLastSentAt: {
      type: Date,
      default: null,
      select: false,
    },
    resetPasswordTokenHash: {
      type: String,
      select: false,
      default: null,
    },
    resetPasswordExpiresAt: {
      type: Date,
      select: false,
      default: null,
    },
    refreshTokenHash: {
      type: String,
      select: false,
      default: null,
    },
    lastLoginAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret) {
        delete ret.passwordHash;
        delete ret.emailVerificationOtpHash;
        delete ret.emailVerificationOtpExpiresAt;
        delete ret.emailVerificationOtpAttempts;
        delete ret.emailVerificationOtpLastSentAt;
        delete ret.resetPasswordOtpHash;
        delete ret.resetPasswordOtpExpiresAt;
        delete ret.resetPasswordOtpAttempts;
        delete ret.resetPasswordOtpLastSentAt;
        delete ret.resetPasswordTokenHash;
        delete ret.resetPasswordExpiresAt;
        delete ret.refreshTokenHash;
        return ret;
      },
    },
  }
);

userSchema.index({ role: 1, accountStatus: 1 });

export const User = mongoose.model('User', userSchema);
