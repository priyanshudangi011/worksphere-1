import { z } from "zod";

export const auditQuerySchema = z.object({
  resourceType: z.string().trim().min(1).max(64).optional(),
  action: z.string().trim().min(1).max(128).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(50)
}).strict();

export type AuditQuery = z.infer<typeof auditQuerySchema>;
