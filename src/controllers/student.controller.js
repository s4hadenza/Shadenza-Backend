import { HTTP_STATUS } from '../constants/httpStatus.js';
import { studentService as defaultStudentService } from '../services/student.service.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { asyncHandler } from '../utils/asyncHandler.js';

/**
 * Factory for student profile HTTP handlers.
 */
export function createStudentController(service = defaultStudentService) {
  return {
    getProfile: asyncHandler(async (req, res) => {
      const userId = req.user?._id || req.user?.id;
      const result = await service.getMyProfile(userId);
      res
        .status(HTTP_STATUS.OK)
        .json(new ApiResponse(HTTP_STATUS.OK, 'Student profile fetched successfully.', result));
    }),

    updateProfile: asyncHandler(async (req, res) => {
      const userId = req.user?._id || req.user?.id;
      const result = await service.updateMyProfile(userId, req.body);
      res
        .status(HTTP_STATUS.OK)
        .json(new ApiResponse(HTTP_STATUS.OK, 'Student profile updated successfully.', result));
    }),

    uploadResume: asyncHandler(async (req, res) => {
      const userId = req.user?._id || req.user?.id;
      const result = await service.uploadMyResume(userId, req.file);
      res
        .status(HTTP_STATUS.OK)
        .json(new ApiResponse(HTTP_STATUS.OK, 'Resume uploaded successfully.', result));
    }),
  };
}

export const studentController = createStudentController();
