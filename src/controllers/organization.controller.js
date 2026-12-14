import { HTTP_STATUS } from '../constants/httpStatus.js';
import { organizationService as defaultOrganizationService } from '../services/organization.service.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { asyncHandler } from '../utils/asyncHandler.js';

/**
 * Factory for organization profile HTTP handlers.
 */
export function createOrganizationController(service = defaultOrganizationService) {
  return {
    getProfile: asyncHandler(async (req, res) => {
      const userId = req.user?._id || req.user?.id;
      const result = await service.getMyProfile(userId);
      res
        .status(HTTP_STATUS.OK)
        .json(
          new ApiResponse(HTTP_STATUS.OK, 'Organization profile fetched successfully.', result)
        );
    }),

    updateProfile: asyncHandler(async (req, res) => {
      const userId = req.user?._id || req.user?.id;
      const result = await service.updateMyProfile(userId, req.body);
      res
        .status(HTTP_STATUS.OK)
        .json(
          new ApiResponse(HTTP_STATUS.OK, 'Organization profile updated successfully.', result)
        );
    }),

    uploadVerificationDoc: asyncHandler(async (req, res) => {
      const userId = req.user?._id || req.user?.id;
      const result = await service.uploadVerificationDoc(userId, req.file);
      res
        .status(HTTP_STATUS.OK)
        .json(
          new ApiResponse(HTTP_STATUS.OK, 'Verification document uploaded successfully.', result)
        );
    }),

    uploadLogo: asyncHandler(async (req, res) => {
      const userId = req.user?._id || req.user?.id;
      const result = await service.uploadLogo(userId, req.file);
      res
        .status(HTTP_STATUS.OK)
        .json(new ApiResponse(HTTP_STATUS.OK, 'Organization logo uploaded successfully.', result));
    }),
  };
}

export const organizationController = createOrganizationController();
