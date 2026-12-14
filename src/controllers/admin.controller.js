import { HTTP_STATUS } from '../constants/httpStatus.js';
import { adminService as defaultAdminService } from '../services/admin.service.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { asyncHandler } from '../utils/asyncHandler.js';

/**
 * Factory for admin HTTP handlers.
 */
export function createAdminController(service = defaultAdminService) {
  return {
    getDashboardStats: asyncHandler(async (_req, res) => {
      const result = await service.getDashboardStats();
      res
        .status(HTTP_STATUS.OK)
        .json(
          new ApiResponse(HTTP_STATUS.OK, 'Admin dashboard statistics fetched successfully.', result)
        );
    }),

    getMe: asyncHandler(async (req, res) => {
      const result = await service.getAdminProfile(req.user);
      res
        .status(HTTP_STATUS.OK)
        .json(new ApiResponse(HTTP_STATUS.OK, 'Admin profile fetched successfully.', result));
    }),

    listStudents: asyncHandler(async (req, res) => {
      const result = await service.listStudents(req.query);
      res
        .status(HTTP_STATUS.OK)
        .json(new ApiResponse(HTTP_STATUS.OK, 'Students fetched successfully.', result));
    }),

    getStudentById: asyncHandler(async (req, res) => {
      const result = await service.getStudentById(req.params.id);
      res
        .status(HTTP_STATUS.OK)
        .json(new ApiResponse(HTTP_STATUS.OK, 'Student fetched successfully.', result));
    }),

    updateStudentStatus: asyncHandler(async (req, res) => {
      const adminId = req.user?._id || req.user?.id;
      const result = await service.updateStudentStatus(adminId, req.params.id, req.body);
      res
        .status(HTTP_STATUS.OK)
        .json(new ApiResponse(HTTP_STATUS.OK, 'Student status updated successfully.', result));
    }),

    listOrganizations: asyncHandler(async (req, res) => {
      const result = await service.listOrganizations(req.query);
      res
        .status(HTTP_STATUS.OK)
        .json(new ApiResponse(HTTP_STATUS.OK, 'Organizations fetched successfully.', result));
    }),

    getOrganizationById: asyncHandler(async (req, res) => {
      const result = await service.getOrganizationById(req.params.id);
      res
        .status(HTTP_STATUS.OK)
        .json(new ApiResponse(HTTP_STATUS.OK, 'Organization fetched successfully.', result));
    }),

    updateOrganizationStatus: asyncHandler(async (req, res) => {
      const adminId = req.user?._id || req.user?.id;
      const result = await service.updateOrganizationStatus(adminId, req.params.id, req.body);
      res
        .status(HTTP_STATUS.OK)
        .json(
          new ApiResponse(HTTP_STATUS.OK, 'Organization status updated successfully.', result)
        );
    }),

    listInternships: asyncHandler(async (req, res) => {
      const result = await service.listInternships(req.query);
      res
        .status(HTTP_STATUS.OK)
        .json(new ApiResponse(HTTP_STATUS.OK, 'Internships fetched successfully.', result));
    }),

    getInternshipById: asyncHandler(async (req, res) => {
      const result = await service.getInternshipById(req.params.id);
      res
        .status(HTTP_STATUS.OK)
        .json(new ApiResponse(HTTP_STATUS.OK, 'Internship fetched successfully.', result));
    }),

    updateInternshipStatus: asyncHandler(async (req, res) => {
      const adminId = req.user?._id || req.user?.id;
      const result = await service.updateInternshipStatus(adminId, req.params.id, req.body);
      res
        .status(HTTP_STATUS.OK)
        .json(
          new ApiResponse(HTTP_STATUS.OK, 'Internship status updated successfully.', result)
        );
    }),

    listReports: asyncHandler(async (req, res) => {
      const result = await service.listReports(req.query);
      res
        .status(HTTP_STATUS.OK)
        .json(new ApiResponse(HTTP_STATUS.OK, 'Reports fetched successfully.', result));
    }),

    getReportById: asyncHandler(async (req, res) => {
      const result = await service.getReportById(req.params.id);
      res
        .status(HTTP_STATUS.OK)
        .json(new ApiResponse(HTTP_STATUS.OK, 'Report fetched successfully.', result));
    }),

    updateReportStatus: asyncHandler(async (req, res) => {
      const adminId = req.user?._id || req.user?.id;
      const result = await service.updateReportStatus(adminId, req.params.id, req.body);
      res
        .status(HTTP_STATUS.OK)
        .json(new ApiResponse(HTTP_STATUS.OK, 'Report status updated successfully.', result));
    }),

    getSettings: asyncHandler(async (_req, res) => {
      const result = await service.getSettings();
      res
        .status(HTTP_STATUS.OK)
        .json(new ApiResponse(HTTP_STATUS.OK, 'Platform settings fetched successfully.', result));
    }),

    updateSettings: asyncHandler(async (req, res) => {
      const adminId = req.user?._id || req.user?.id;
      const result = await service.updateSettings(adminId, req.body);
      res
        .status(HTTP_STATUS.OK)
        .json(new ApiResponse(HTTP_STATUS.OK, 'Platform settings updated successfully.', result));
    }),

    listAuditLogs: asyncHandler(async (req, res) => {
      const result = await service.listAuditLogs(req.query);
      res
        .status(HTTP_STATUS.OK)
        .json(new ApiResponse(HTTP_STATUS.OK, 'Audit logs fetched successfully.', result));
    }),

    listApplications: asyncHandler(async (req, res) => {
      const result = await service.listApplications(req.query);
      res
        .status(HTTP_STATUS.OK)
        .json(new ApiResponse(HTTP_STATUS.OK, 'Applications fetched successfully.', result));
    }),
  };
}

export const adminController = createAdminController();
