import type { Request, Response } from "express";
import { AppError } from "../../errors/app-error.js";
import { notificationService } from "./notification.service.js";
import { notificationQuerySchema } from "./notification.schemas.js";

function getUserId(request: Request) {
  if (!request.auth) {
    throw new AppError("Authentication required.", 401);
  }
  return request.auth.userId;
}

function getNotificationId(request: Request) {
  const { notificationId } = request.params;
  if (typeof notificationId !== "string" || !notificationId) {
    throw new AppError("Notification is required.", 400);
  }
  return notificationId;
}

export const notificationController = {
  async list(request: Request, response: Response) {
    const query = notificationQuerySchema.parse(request.query);
    const result = await notificationService.listForUser(getUserId(request), query);
    response.status(200).json({
      ...result,
      pagination: { page: query.page, pageSize: query.pageSize, total: result.total }
    });
  },

  async markRead(request: Request, response: Response) {
    await notificationService.markRead(getUserId(request), getNotificationId(request), true);
    response.status(204).end();
  },

  async markUnread(request: Request, response: Response) {
    await notificationService.markRead(getUserId(request), getNotificationId(request), false);
    response.status(204).end();
  }
};
