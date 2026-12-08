import { z } from "zod";

const taskFields = {
  title: z.string().trim().min(2).max(200),
  description: z.string().trim().max(10000).nullable().optional(),
  status: z.enum(["TODO", "IN_PROGRESS", "IN_REVIEW", "DONE", "BLOCKED"]).optional(),
  priority: z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]).optional(),
  assigneeId: z.string().trim().min(1).max(128).nullable().optional(),
  parentId: z.string().trim().min(1).max(128).nullable().optional(),
  dueAt: z.iso.datetime().nullable().optional()
};

export const createTaskSchema = z.object({
  ...taskFields,
  title: taskFields.title
}).strict();

export const updateTaskSchema = z.object(taskFields).strict().partial().refine(
  (value) => Object.keys(value).length > 0,
  { message: "At least one task field is required." }
);

export const updateTaskStatusSchema = z.object({
  status: z.enum(["TODO", "IN_PROGRESS", "IN_REVIEW", "DONE", "BLOCKED"])
}).strict();

export const taskQuerySchema = z.object({
  status: z.enum(["TODO", "IN_PROGRESS", "IN_REVIEW", "DONE", "BLOCKED"]).optional(),
  priority: z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]).optional(),
  assigneeId: z.string().trim().min(1).optional(),
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20)
}).strict();

export const createCommentSchema = z.object({
  body: z.string().trim().min(1).max(5000)
}).strict();

export const createAttachmentMetadataSchema = z.object({
  originalName: z.string().trim().min(1).max(255),
  mimeType: z.enum(["application/pdf", "image/png", "image/jpeg", "image/webp", "text/plain"]),
  sizeBytes: z.number().int().positive().max(10 * 1024 * 1024)
}).strict();

export type CreateTaskInput = z.infer<typeof createTaskSchema>;
export type UpdateTaskInput = z.infer<typeof updateTaskSchema>;
export type UpdateTaskStatusInput = z.infer<typeof updateTaskStatusSchema>;
export type TaskQuery = z.infer<typeof taskQuerySchema>;
export type CreateCommentInput = z.infer<typeof createCommentSchema>;
export type CreateAttachmentMetadataInput = z.infer<typeof createAttachmentMetadataSchema>;
