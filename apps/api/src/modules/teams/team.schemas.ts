import { z } from "zod";

export const createTeamSchema = z.object({
  name: z.string().trim().min(2).max(100)
}).strict();

export const updateTeamSchema = z.object({
  name: z.string().trim().min(2).max(100)
}).strict();

export const addTeamMemberSchema = z.object({
  userId: z.string().trim().min(1).max(128),
  role: z.enum(["MEMBER", "LEAD"]).default("MEMBER")
}).strict();

export type CreateTeamInput = z.infer<typeof createTeamSchema>;
export type UpdateTeamInput = z.infer<typeof updateTeamSchema>;
export type AddTeamMemberInput = z.infer<typeof addTeamMemberSchema>;
