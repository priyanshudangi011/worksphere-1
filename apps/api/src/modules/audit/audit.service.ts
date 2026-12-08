import type { Prisma } from "../../generated/client.js";
import { auditRepository, type AuditEventInput } from "./audit.repository.js";
import type { AuditQuery } from "./audit.schemas.js";

export const auditService = {
  record(event: AuditEventInput, transaction?: Prisma.TransactionClient) {
    return auditRepository.record(event, transaction);
  },

  list(organizationId: string, query: AuditQuery) {
    return auditRepository.list(organizationId, query);
  }
};
