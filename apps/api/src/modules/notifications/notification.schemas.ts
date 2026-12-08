import { z } from "zod";

export const notificationQuerySchema = z.object({
  organizationId: z.string().trim().min(1).optional(),
  unreadOnly: z.enum(["true", "false"]).default("false"),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20)
}).strict();

export type NotificationQuery = z.infer<typeof notificationQuerySchema>;
