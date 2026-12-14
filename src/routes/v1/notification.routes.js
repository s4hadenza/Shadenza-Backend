import { Router } from 'express';
import { z } from 'zod';
import { notificationController } from '../../controllers/notification.controller.js';
import { authenticate as defaultAuthenticate } from '../../middlewares/auth.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import {
  objectIdSchema,
  paginationFields,
  queryBooleanSchema,
} from '../../validators/common.validator.js';

export const listNotificationsSchema = z.object({
  query: z
    .object({
      ...paginationFields,
      isRead: queryBooleanSchema.optional(),
    })
    .strict(),
});

export const notificationIdParamSchema = z.object({
  params: z
    .object({
      id: objectIdSchema,
    })
    .strict(),
});

/**
 * Builds the notification router for authenticated users (students, organizations, admins).
 */
export function createNotificationRouter(controller = notificationController, options = {}) {
  const router = Router();
  const authenticate = options.authenticate || defaultAuthenticate;

  router.get('/', authenticate, validate(listNotificationsSchema), controller.listMyNotifications);
  router.get('/unread-count', authenticate, controller.getUnreadCount);
  router.patch('/read-all', authenticate, controller.markAllAsRead);
  router.patch('/:id/read', authenticate, validate(notificationIdParamSchema), controller.markAsRead);

  return router;
}

export default createNotificationRouter();
