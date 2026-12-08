import type { Prisma } from "../../generated/client.js";
import { prisma } from "../../db/prisma.js";
import type { AuditQuery } from "./audit.schemas.js";

export type AuditEventInput = {
  organizationId: string;
  actorId: string | null;
  action: string;
  resourceType: string;
  resourceId: string;
  metadata?: Prisma.InputJsonObject;
};

export const auditRepository = {
  record(input: AuditEventInput, transaction?: Prisma.TransactionClient) {
    return (transaction ?? prisma).auditLog.create({
      data: input,
      select: { id: true }
    });
  },

  async list(organizationId: string, query: AuditQuery) {
    const where = {
      organizationId,
      ...(query.resourceType ? { resourceType: query.resourceType } : {}),
      ...(query.action ? { action: query.action } : {})
    };
    const [events, total] = await Promise.all([
      prisma.auditLog.findMany({
        where,
        select: {
          id: true,
          organizationId: true,
          actorId: true,
          action: true,
          resourceType: true,
          resourceId: true,
          metadata: true,
          createdAt: true,
          actor: { select: { id: true, name: true } }
        },
        orderBy: { createdAt: "desc" },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize
      }),
      prisma.auditLog.count({ where })
    ]);

    return { events, total };
  }
};
