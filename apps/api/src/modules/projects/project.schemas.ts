import { z } from "zod";

const projectFields = {
  name: z.string().trim().min(2).max(150),
  description: z.string().trim().max(5000).nullable().optional(),
  status: z.enum(["PLANNING", "ACTIVE", "ON_HOLD", "COMPLETED", "ARCHIVED"]).optional(),
  startsAt: z.iso.datetime().nullable().optional(),
  dueAt: z.iso.datetime().nullable().optional()
};

function validateProjectDates(
  value: { startsAt?: string | null; dueAt?: string | null },
  context: z.RefinementCtx
) {
  if (value.startsAt && value.dueAt && value.startsAt > value.dueAt) {
    context.addIssue({
      code: "custom",
      path: ["dueAt"],
      message: "Due date must be on or after the project start date."
    });
  }
}

export const createProjectSchema = z.object({
  ...projectFields,
  name: projectFields.name,
  status: projectFields.status
}).strict().superRefine(validateProjectDates);

export const updateProjectSchema = z.object({
  ...projectFields
}).strict().partial().refine((value) => Object.keys(value).length > 0, {
  message: "At least one project field is required."
}).superRefine(validateProjectDates);

export const addProjectMemberSchema = z.object({
  userId: z.string().trim().min(1).max(128),
  role: z.enum(["PROJECT_MANAGER", "MEMBER"])
}).strict();

export const projectQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  status: projectFields.status,
  sort: z.enum(["recent", "name", "due"]).default("recent"),
  page: z.coerce.number().int().min(1).max(1_000_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20)
}).strict();
export type ProjectQuery = z.infer<typeof projectQuerySchema>;

export const createMilestoneSchema = z.object({
  title: z.string().trim().min(2).max(200),
  description: z.string().trim().max(5000).nullable().optional(),
  status: z.enum(["PLANNED", "IN_PROGRESS", "COMPLETED", "BLOCKED"]).optional(),
  dueAt: z.iso.datetime().nullable().optional()
}).strict();

export const updateMilestoneSchema = createMilestoneSchema.partial().refine(
  (value) => Object.keys(value).length > 0,
  { message: "At least one milestone field is required." }
).strict();

export type CreateProjectInput = z.infer<typeof createProjectSchema>;
export type UpdateProjectInput = z.infer<typeof updateProjectSchema>;
export type AddProjectMemberInput = z.infer<typeof addProjectMemberSchema>;
export type CreateMilestoneInput = z.infer<typeof createMilestoneSchema>;
export type UpdateMilestoneInput = z.infer<typeof updateMilestoneSchema>;
