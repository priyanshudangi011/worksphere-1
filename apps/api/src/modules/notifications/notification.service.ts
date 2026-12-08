import { AppError } from "../../errors/app-error.js";
import { notificationRepository } from "./notification.repository.js";
import type { NotificationQuery } from "./notification.schemas.js";

export const notificationService = {
  listForUser(userId: string, query: NotificationQuery) {
    return notificationRepository.listForUser(userId, query);
  },

  async markRead(userId: string, notificationId: string, isRead: boolean) {
    const updated = await notificationRepository.markRead(userId, notificationId, isRead);
    if (!updated) {
      throw new AppError("Notification not found.", 404);
    }
  }
};
