import { z } from "zod";

export const createOrganizationSchema = z.object({
  name: z.string().trim().min(2).max(100)
}).strict();

export const updateOrganizationSchema = z.object({
  name: z.string().trim().min(2).max(100)
}).strict();

export type CreateOrganizationInput = z.infer<typeof createOrganizationSchema>;
export type UpdateOrganizationInput = z.infer<typeof updateOrganizationSchema>;
