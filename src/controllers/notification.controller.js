import { HTTP_STATUS } from '../constants/httpStatus.js';
import { notificationService as defaultNotificationService } from '../services/notification.service.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { asyncHandler } from '../utils/asyncHandler.js';

/**
 * Factory for notification HTTP handlers.
 */
export function createNotificationController(service = defaultNotificationService) {
  return {
    listMyNotifications: asyncHandler(async (req, res) => {
      const userId = req.user?._id || req.user?.id;
      const result = await service.listUserNotifications(userId, req.query);
      res
        .status(HTTP_STATUS.OK)
        .json(new ApiResponse(HTTP_STATUS.OK, 'Notifications fetched successfully.', result));
    }),

    getUnreadCount: asyncHandler(async (req, res) => {
      const userId = req.user?._id || req.user?.id;
      const result = await service.getUnreadCount(userId);
      res
        .status(HTTP_STATUS.OK)
        .json(new ApiResponse(HTTP_STATUS.OK, 'Unread notification count fetched.', result));
    }),

    markAsRead: asyncHandler(async (req, res) => {
      const userId = req.user?._id || req.user?.id;
      const result = await service.markAsRead(userId, req.params.id);
      res
        .status(HTTP_STATUS.OK)
        .json(new ApiResponse(HTTP_STATUS.OK, 'Notification marked as read.', result));
    }),

    markAllAsRead: asyncHandler(async (req, res) => {
      const userId = req.user?._id || req.user?.id;
      const result = await service.markAllAsRead(userId);
      res
        .status(HTTP_STATUS.OK)
        .json(new ApiResponse(HTTP_STATUS.OK, 'All notifications marked as read.', result));
    }),
  };
}

export const notificationController = createNotificationController();
