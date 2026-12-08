import { prisma } from "../../db/prisma.js";
import type { NotificationQuery } from "./notification.schemas.js";

export const notificationRepository = {
  async listForUser(userId: string, query: NotificationQuery) {
    const where = {
      userId,
      organization: { memberships: { some: { userId } } },
      ...(query.organizationId ? { organizationId: query.organizationId } : {}),
      ...(query.unreadOnly === "true" ? { readAt: null } : {})
    };
    const [notifications, total] = await Promise.all([
      prisma.notification.findMany({
        where,
        select: {
          id: true,
          organizationId: true,
          type: true,
          title: true,
          body: true,
          metadata: true,
          readAt: true,
          createdAt: true
        },
        orderBy: { createdAt: "desc" },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize
      }),
      prisma.notification.count({ where })
    ]);

    return { notifications, total };
  },

  async markRead(userId: string, notificationId: string, isRead: boolean) {
    const result = await prisma.notification.updateMany({
      where: {
        id: notificationId,
        userId,
        organization: { memberships: { some: { userId } } }
      },
      data: { readAt: isRead ? new Date() : null }
    });
    return result.count > 0;
  }
};
