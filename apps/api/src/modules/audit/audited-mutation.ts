import type { Prisma } from "../../generated/client.js";
import { prisma } from "../../db/prisma.js";
import type { DomainEvent } from "../../jobs/domain-queue.js";
import { enqueueDomainEvent } from "../../jobs/domain-queue.js";
import { auditService } from "./audit.service.js";
import type { AuditEventInput } from "./audit.repository.js";

export async function auditedMutation<T>(
  mutation: (transaction: Prisma.TransactionClient) => Promise<T>,
  audit: (result: T) => AuditEventInput,
  event?: (result: T) => DomainEvent | undefined
) {
  return prisma.$transaction(async (transaction) => {
    const result = await mutation(transaction);
    await auditService.record(audit(result), transaction);
    const domainEvent = event?.(result);
    if (domainEvent) {
      await enqueueDomainEvent(domainEvent, transaction);
    }
    return result;
  });
}
