import {
  deleteFromCloudinary,
  uploadBufferToCloudinary,
} from '../config/cloudinary.js';
import { HTTP_STATUS } from '../constants/httpStatus.js';
import { Organization, ORGANIZATION_STATUSES } from '../models/Organization.js';
import { ApiError } from '../utils/ApiError.js';

function sanitizeOrganizationProfile(orgDoc) {
  const plain = typeof orgDoc.toJSON === 'function' ? orgDoc.toJSON() : { ...orgDoc };
  delete plain.verificationDocPublicId;
  return {
    id: String(plain._id || plain.id),
    user: String(plain.user),
    organizationName: plain.organizationName,
    slug: plain.slug,
    description: plain.description ?? '',
    about: plain.description ?? '',
    website: plain.website ?? null,
    industry: plain.industry ?? '',
    orgType: plain.orgType ?? '',
    companySize: plain.companySize ?? '',
    location: plain.location ?? '',
    logoUrl: plain.logoUrl ?? null,
    verificationDocUrl: plain.verificationDocUrl ?? null,
    contactEmail: plain.contactEmail ?? null,
    workEmail: plain.contactEmail ?? null,
    contactPhone: plain.contactPhone ?? null,
    phone: plain.contactPhone ?? null,
    status: plain.status,
    rejectionReason: plain.rejectionReason ?? null,
    approvedAt: plain.approvedAt ?? null,
    createdAt: plain.createdAt ?? null,
    updatedAt: plain.updatedAt ?? null,
  };
}

/**
 * Factory for organization profile business logic service.
 */
export function createOrganizationService({
  OrganizationModel = Organization,
  uploadBuffer = uploadBufferToCloudinary,
  deleteAsset = deleteFromCloudinary,
  getBaseFolder = () => (process.env.CLOUDINARY_FOLDER || 'SHADENZA').trim() || 'SHADENZA',
} = {}) {
  async function findAuthorizedOrganization(userId) {
    if (!userId) {
      throw new ApiError(HTTP_STATUS.UNAUTHORIZED, 'Authentication required');
    }

    const org = await OrganizationModel.findOne({ user: userId });
    if (!org) {
      throw new ApiError(HTTP_STATUS.NOT_FOUND, 'Organization profile not found');
    }

    if (org.status === ORGANIZATION_STATUSES.BLOCKED) {
      throw new ApiError(HTTP_STATUS.FORBIDDEN, 'Organization account is blocked');
    }

    return org;
  }

  async function getMyProfile(userId) {
    const org = await findAuthorizedOrganization(userId);
    return {
      organization: sanitizeOrganizationProfile(org),
    };
  }

  async function updateMyProfile(userId, input) {
    const org = await findAuthorizedOrganization(userId);

    const directFields = [
      'organizationName',
      'website',
      'industry',
      'orgType',
      'companySize',
      'location',
      'logoUrl',
      'verificationDocUrl',
    ];

    for (const field of directFields) {
      if (Object.hasOwn(input, field) && input[field] !== undefined) {
        org[field] = input[field];
      }
    }

    if (Object.hasOwn(input, 'description') && input.description !== undefined) {
      org.description = input.description;
    } else if (Object.hasOwn(input, 'about') && input.about !== undefined) {
      org.description = input.about;
    }

    if (Object.hasOwn(input, 'contactEmail') && input.contactEmail !== undefined) {
      org.contactEmail = input.contactEmail;
    } else if (Object.hasOwn(input, 'workEmail') && input.workEmail !== undefined) {
      org.contactEmail = input.workEmail;
    }

    if (Object.hasOwn(input, 'contactPhone') && input.contactPhone !== undefined) {
      org.contactPhone = input.contactPhone;
    } else if (Object.hasOwn(input, 'phone') && input.phone !== undefined) {
      org.contactPhone = input.phone;
    }

    await org.save();

    return {
      organization: sanitizeOrganizationProfile(org),
    };
  }

  async function uploadVerificationDoc(userId, file) {
    if (!userId) {
      throw new ApiError(HTTP_STATUS.UNAUTHORIZED, 'Authentication required');
    }
    if (!file?.buffer) {
      throw new ApiError(HTTP_STATUS.BAD_REQUEST, 'Verification document file is required');
    }

    const org = await OrganizationModel.findOne({ user: userId }).select('+verificationDocPublicId');
    if (!org) {
      throw new ApiError(HTTP_STATUS.NOT_FOUND, 'Organization profile not found');
    }
    if (org.status === ORGANIZATION_STATUSES.BLOCKED) {
      throw new ApiError(HTTP_STATUS.FORBIDDEN, 'Organization account is blocked');
    }

    const oldPublicId = org.verificationDocPublicId;
    const resourceType = file.mimetype === 'application/pdf' ? 'raw' : 'image';
    const baseFolder = getBaseFolder();
    const uploaded = await uploadBuffer(file.buffer, {
      folder: `${baseFolder}/org-docs`,
      resourceType,
    });

    org.verificationDocUrl = uploaded.url;
    org.verificationDocPublicId = uploaded.publicId;
    await org.save();

    if (oldPublicId && oldPublicId !== uploaded.publicId) {
      await deleteAsset(oldPublicId, 'auto');
    }

    return {
      organization: sanitizeOrganizationProfile(org),
    };
  }

  async function uploadLogo(userId, file) {
    if (!file?.buffer) {
      throw new ApiError(HTTP_STATUS.BAD_REQUEST, 'Organization logo file is required');
    }

    const org = await findAuthorizedOrganization(userId);
    const baseFolder = getBaseFolder();
    const uploaded = await uploadBuffer(file.buffer, {
      folder: `${baseFolder}/logos`,
      resourceType: 'image',
    });

    org.logoUrl = uploaded.url;
    await org.save();

    return {
      organization: sanitizeOrganizationProfile(org),
    };
  }

  return {
    getMyProfile,
    updateMyProfile,
    uploadVerificationDoc,
    uploadLogo,
  };
}

export const organizationService = createOrganizationService();
