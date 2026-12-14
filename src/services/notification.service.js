import { HTTP_STATUS } from '../constants/httpStatus.js';
import { Notification, NOTIFICATION_TYPES } from '../models/Notification.js';
import { ApiError } from '../utils/ApiError.js';
import { parsePagination } from '../utils/pagination.js';

function sanitizeNotification(doc) {
  const plain = typeof doc.toJSON === 'function' ? doc.toJSON() : { ...doc };
  return {
    id: String(plain._id || plain.id),
    user: String(plain.user),
    type: plain.type,
    title: plain.title,
    message: plain.message,
    isRead: Boolean(plain.isRead),
    readAt: plain.readAt ?? null,
    metadata: plain.metadata || {},
    createdAt: plain.createdAt ?? null,
  };
}

/**
 * Factory for in-app notification service.
 */
export function createNotificationService({ NotificationModel = Notification } = {}) {
  async function createNotification({
    user,
    type = NOTIFICATION_TYPES.SYSTEM,
    title,
    message,
    metadata = {},
    dedupeKey = null,
  }) {
    if (!user || !title || !message) {
      return null;
    }

    const finalMetadata = dedupeKey ? { ...metadata, dedupeKey } : metadata;

    if (dedupeKey && typeof NotificationModel.findOne === 'function') {
      const existing = await NotificationModel.findOne({
        user,
        type,
        'metadata.dedupeKey': dedupeKey,
      });
      if (existing) {
        return sanitizeNotification(existing);
      }
    }

    const created = await NotificationModel.create({
      user,
      type,
      title,
      message,
      metadata: finalMetadata,
    });
    const doc = Array.isArray(created) ? created[0] : created;
    return sanitizeNotification(doc);
  }

  async function notifySafely(payload) {
    try {
      return await createNotification(payload);
    } catch {
      return null;
    }
  }

  async function listUserNotifications(userId, query = {}) {
    const { page, limit, skip } = parsePagination(query);
    const filter = { user: userId };
    if (typeof query.isRead === 'boolean') {
      filter.isRead = query.isRead;
    }

    const [items, total, unreadCount] = await Promise.all([
      NotificationModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
      NotificationModel.countDocuments(filter),
      NotificationModel.countDocuments({ user: userId, isRead: false }),
    ]);

    return {
      notifications: items.map((item) => sanitizeNotification(item)),
      unreadCount,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
      },
    };
  }

  async function getUnreadCount(userId) {
    const unreadCount = await NotificationModel.countDocuments({
      user: userId,
      isRead: false,
    });
    return { unreadCount };
  }

  async function markAsRead(userId, notificationId) {
    const notification = await NotificationModel.findById(notificationId);
    if (!notification) {
      throw new ApiError(HTTP_STATUS.NOT_FOUND, 'Notification not found');
    }
    if (String(notification.user) !== String(userId)) {
      throw new ApiError(HTTP_STATUS.FORBIDDEN, 'You do not have access to this notification');
    }

    if (!notification.isRead) {
      notification.isRead = true;
      notification.readAt = new Date();
      await notification.save();
    }

    return { notification: sanitizeNotification(notification) };
  }

  async function markAllAsRead(userId) {
    await NotificationModel.updateMany(
      { user: userId, isRead: false },
      { $set: { isRead: true, readAt: new Date() } }
    );
    return { markedAllRead: true, unreadCount: 0 };
  }

  return {
    createNotification,
    notifySafely,
    listUserNotifications,
    getUnreadCount,
    markAsRead,
    markAllAsRead,
  };
}

export const notificationService = createNotificationService();
