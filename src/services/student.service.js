import {
  deleteFromCloudinary,
  uploadBufferToCloudinary,
} from '../config/cloudinary.js';
import { HTTP_STATUS } from '../constants/httpStatus.js';
import { StudentProfile } from '../models/StudentProfile.js';
import { ApiError } from '../utils/ApiError.js';

const UPDATABLE_STUDENT_FIELDS = [
  'headline',
  'bio',
  'university',
  'degree',
  'graduationYear',
  'skills',
  'interests',
  'location',
  'portfolioUrl',
  'linkedinUrl',
  'githubUrl',
  'resumeUrl',
  'phone',
  'availability',
];

function sanitizeStudentProfile(profileDoc) {
  const plain = typeof profileDoc.toJSON === 'function' ? profileDoc.toJSON() : { ...profileDoc };
  delete plain.resumePublicId;
  return {
    id: String(plain._id || plain.id),
    user: String(plain.user),
    headline: plain.headline ?? '',
    bio: plain.bio ?? '',
    university: plain.university ?? '',
    degree: plain.degree ?? '',
    graduationYear: plain.graduationYear ?? null,
    skills: Array.isArray(plain.skills) ? plain.skills : [],
    interests: Array.isArray(plain.interests) ? plain.interests : [],
    location: plain.location ?? '',
    portfolioUrl: plain.portfolioUrl ?? null,
    linkedinUrl: plain.linkedinUrl ?? null,
    githubUrl: plain.githubUrl ?? null,
    resumeUrl: plain.resumeUrl ?? null,
    phone: plain.phone ?? null,
    availability: plain.availability ?? '',
    status: plain.status,
    rejectionReason: plain.rejectionReason ?? null,
    approvedAt: plain.approvedAt ?? null,
    createdAt: plain.createdAt ?? null,
    updatedAt: plain.updatedAt ?? null,
  };
}

/**
 * Factory for student profile business logic service.
 */
export function createStudentService({
  StudentProfileModel = StudentProfile,
  uploadBuffer = uploadBufferToCloudinary,
  deleteAsset = deleteFromCloudinary,
  getBaseFolder = () => (process.env.CLOUDINARY_FOLDER || 'SHADENZA').trim() || 'SHADENZA',
} = {}) {
  async function findOrCreateProfile(userId) {
    let profile = await StudentProfileModel.findOne({ user: userId });
    if (profile) {
      return profile;
    }

    try {
      const created = await StudentProfileModel.create({ user: userId });
      profile = Array.isArray(created) ? created[0] : created;
      return profile;
    } catch (err) {
      if (err?.code === 11000) {
        const existing = await StudentProfileModel.findOne({ user: userId });
        if (existing) {
          return existing;
        }
      }
      throw err;
    }
  }

  async function getMyProfile(userId) {
    if (!userId) {
      throw new ApiError(HTTP_STATUS.UNAUTHORIZED, 'Authentication required');
    }

    const profile = await findOrCreateProfile(userId);
    return {
      profile: sanitizeStudentProfile(profile),
    };
  }

  async function updateMyProfile(userId, input) {
    if (!userId) {
      throw new ApiError(HTTP_STATUS.UNAUTHORIZED, 'Authentication required');
    }

    const profile = await findOrCreateProfile(userId);

    if (
      Object.hasOwn(input, 'resumeUrl') &&
      input.resumeUrl !== undefined &&
      !input.resumeUrl
    ) {
      throw new ApiError(
        HTTP_STATUS.BAD_REQUEST,
        'Resume is compulsory and cannot be deleted from your profile'
      );
    }

    const nextResumeUrl =
      Object.hasOwn(input, 'resumeUrl') && input.resumeUrl !== undefined
        ? input.resumeUrl
        : profile.resumeUrl;

    if (!nextResumeUrl) {
      throw new ApiError(
        HTTP_STATUS.BAD_REQUEST,
        'Resume is compulsory. Please upload your resume before saving your profile'
      );
    }

    for (const field of UPDATABLE_STUDENT_FIELDS) {
      if (Object.hasOwn(input, field) && input[field] !== undefined) {
        profile[field] = input[field];
      }
    }

    await profile.save();

    return {
      profile: sanitizeStudentProfile(profile),
    };
  }

  async function uploadMyResume(userId, file) {
    if (!userId) {
      throw new ApiError(HTTP_STATUS.UNAUTHORIZED, 'Authentication required');
    }
    if (!file?.buffer) {
      throw new ApiError(HTTP_STATUS.BAD_REQUEST, 'Resume file is required');
    }

    let profile = await StudentProfileModel.findOne({ user: userId }).select('+resumePublicId');
    if (!profile) {
      profile = await findOrCreateProfile(userId);
    }

    const oldPublicId = profile.resumePublicId;
    const baseFolder = getBaseFolder();
    const uploaded = await uploadBuffer(file.buffer, {
      folder: `${baseFolder}/resumes`,
      resourceType: 'raw',
    });

    profile.resumeUrl = uploaded.url;
    profile.resumePublicId = uploaded.publicId;
    await profile.save();

    if (oldPublicId && oldPublicId !== uploaded.publicId) {
      await deleteAsset(oldPublicId, 'raw');
    }

    return {
      profile: sanitizeStudentProfile(profile),
    };
  }

  return {
    getMyProfile,
    updateMyProfile,
    uploadMyResume,
  };
}

export const studentService = createStudentService();
