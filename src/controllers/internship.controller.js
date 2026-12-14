import { HTTP_STATUS } from '../constants/httpStatus.js';
import { internshipService as defaultInternshipService } from '../services/internship.service.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { asyncHandler } from '../utils/asyncHandler.js';

/**
 * Factory for internship HTTP handlers.
 */
export function createInternshipController(service = defaultInternshipService) {
  return {
    createInternship: asyncHandler(async (req, res) => {
      const userId = req.user?._id || req.user?.id;
      const result = await service.createInternship(req.organization, userId, req.body);
      res
        .status(HTTP_STATUS.CREATED)
        .json(new ApiResponse(HTTP_STATUS.CREATED, 'Internship created successfully.', result));
    }),

    listOrganizationInternships: asyncHandler(async (req, res) => {
      const result = await service.listOrganizationInternships(req.organization, req.query);
      res
        .status(HTTP_STATUS.OK)
        .json(
          new ApiResponse(
            HTTP_STATUS.OK,
            'Organization internships fetched successfully.',
            result
          )
        );
    }),

    getOrganizationInternshipById: asyncHandler(async (req, res) => {
      const result = await service.getOrganizationInternshipById(req.organization, req.params.id);
      res
        .status(HTTP_STATUS.OK)
        .json(new ApiResponse(HTTP_STATUS.OK, 'Internship fetched successfully.', result));
    }),

    updateOrganizationInternship: asyncHandler(async (req, res) => {
      const result = await service.updateOrganizationInternship(
        req.organization,
        req.params.id,
        req.body
      );
      res
        .status(HTTP_STATUS.OK)
        .json(new ApiResponse(HTTP_STATUS.OK, 'Internship updated successfully.', result));
    }),

    updateOrganizationInternshipStatus: asyncHandler(async (req, res) => {
      const result = await service.updateOrganizationInternshipStatus(
        req.organization,
        req.params.id,
        req.body.status
      );
      res
        .status(HTTP_STATUS.OK)
        .json(new ApiResponse(HTTP_STATUS.OK, 'Internship status updated successfully.', result));
    }),

    listPublicInternships: asyncHandler(async (req, res) => {
      const result = await service.listPublicInternships(req.query);
      res
        .status(HTTP_STATUS.OK)
        .json(new ApiResponse(HTTP_STATUS.OK, 'Internships fetched successfully.', result));
    }),

    getPublicInternshipById: asyncHandler(async (req, res) => {
      const result = await service.getPublicInternshipById(req.params.id);
      res
        .status(HTTP_STATUS.OK)
        .json(new ApiResponse(HTTP_STATUS.OK, 'Internship fetched successfully.', result));
    }),

    saveInternship: asyncHandler(async (req, res) => {
      const userId = req.user?._id || req.user?.id;
      const result = await service.saveInternship(userId, req.params.id);
      res
        .status(HTTP_STATUS.CREATED)
        .json(new ApiResponse(HTTP_STATUS.CREATED, 'Internship saved successfully.', result));
    }),

    unsaveInternship: asyncHandler(async (req, res) => {
      const userId = req.user?._id || req.user?.id;
      const result = await service.unsaveInternship(userId, req.params.id);
      res
        .status(HTTP_STATUS.OK)
        .json(new ApiResponse(HTTP_STATUS.OK, 'Internship removed from saved list.', result));
    }),

    listSavedInternships: asyncHandler(async (req, res) => {
      const userId = req.user?._id || req.user?.id;
      const result = await service.listSavedInternships(userId, req.query);
      res
        .status(HTTP_STATUS.OK)
        .json(new ApiResponse(HTTP_STATUS.OK, 'Saved internships fetched successfully.', result));
    }),
  };
}

export const internshipController = createInternshipController();
