import { HTTP_STATUS } from '../constants/httpStatus.js';
import { reportService as defaultReportService } from '../services/report.service.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { asyncHandler } from '../utils/asyncHandler.js';

/**
 * Factory for report HTTP handlers.
 */
export function createReportController(service = defaultReportService) {
  return {
    createReport: asyncHandler(async (req, res) => {
      const userId = req.user?._id || req.user?.id;
      const result = await service.createReport(userId, req.body);
      res
        .status(HTTP_STATUS.CREATED)
        .json(new ApiResponse(HTTP_STATUS.CREATED, 'Report submitted successfully.', result));
    }),
  };
}

export const reportController = createReportController();
