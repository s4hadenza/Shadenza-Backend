import { HTTP_STATUS } from '../constants/httpStatus.js';
import { applicationService as defaultApplicationService } from '../services/application.service.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { asyncHandler } from '../utils/asyncHandler.js';

/**
 * Factory for application HTTP handlers.
 */
export function createApplicationController(service = defaultApplicationService) {
  return {
    submitApplication: asyncHandler(async (req, res) => {
      const userId = req.user?._id || req.user?.id;
      const payload = {
        ...req.body,
        internshipId: req.body.internshipId || req.params.internshipId,
      };
      const result = await service.submitApplication(userId, payload);
      res
        .status(HTTP_STATUS.CREATED)
        .json(new ApiResponse(HTTP_STATUS.CREATED, 'Application submitted successfully.', result));
    }),

    listMyApplications: asyncHandler(async (req, res) => {
      const userId = req.user?._id || req.user?.id;
      const result = await service.listMyApplications(userId, req.query);
      res
        .status(HTTP_STATUS.OK)
        .json(new ApiResponse(HTTP_STATUS.OK, 'Applications fetched successfully.', result));
    }),

    getMyApplicationById: asyncHandler(async (req, res) => {
      const userId = req.user?._id || req.user?.id;
      const result = await service.getMyApplicationById(userId, req.params.id);
      res
        .status(HTTP_STATUS.OK)
        .json(new ApiResponse(HTTP_STATUS.OK, 'Application fetched successfully.', result));
    }),

    listOrganizationApplications: asyncHandler(async (req, res) => {
      const query = {
        ...req.query,
        internshipId: req.query.internshipId || req.params.internshipId,
      };
      const result = await service.listOrganizationApplications(req.organization, query);
      res
        .status(HTTP_STATUS.OK)
        .json(
          new ApiResponse(
            HTTP_STATUS.OK,
            'Organization applications fetched successfully.',
            result
          )
        );
    }),

    getOrganizationApplicationById: asyncHandler(async (req, res) => {
      const result = await service.getOrganizationApplicationById(req.organization, req.params.id);
      res
        .status(HTTP_STATUS.OK)
        .json(new ApiResponse(HTTP_STATUS.OK, 'Application fetched successfully.', result));
    }),

    updateOrganizationApplicationStatus: asyncHandler(async (req, res) => {
      const userId = req.user?._id || req.user?.id;
      const applicationId = req.params.id || req.params.applicationId;
      const result = await service.updateOrganizationApplicationStatus(
        req.organization,
        userId,
        applicationId,
        req.body.status
      );
      res
        .status(HTTP_STATUS.OK)
        .json(new ApiResponse(HTTP_STATUS.OK, 'Application status updated successfully.', result));
    }),
  };
}

export const applicationController = createApplicationController();
