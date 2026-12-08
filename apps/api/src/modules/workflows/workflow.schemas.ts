import { z } from "zod";

export const workflowConditionsSchema = z.object({
  status: z.enum(["TODO", "IN_PROGRESS", "IN_REVIEW", "DONE", "BLOCKED"]).optional(),
  priority: z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]).optional()
}).strict();

const actionConfigSchema = z.object({
  message: z.string().trim().min(1).max(500).optional()
}).strict();

const workflowFields = {
  name: z.string().trim().min(2).max(120),
  trigger: z.enum(["TASK_CREATED", "TASK_STATUS_CHANGED", "MILESTONE_COMPLETED"]),
  conditions: workflowConditionsSchema.nullable().optional(),
  action: z.enum(["NOTIFY_ASSIGNEE", "NOTIFY_PROJECT_MANAGERS"]),
  actionConfig: actionConfigSchema.nullable().optional(),
  enabled: z.boolean().optional()
};

export const createWorkflowSchema = z.object({
  ...workflowFields,
  name: workflowFields.name,
  trigger: workflowFields.trigger,
  action: workflowFields.action
}).strict();

export const updateWorkflowSchema = z.object(workflowFields).strict().partial().refine(
  (value) => Object.keys(value).length > 0,
  { message: "At least one workflow field is required." }
);

export type CreateWorkflowInput = z.infer<typeof createWorkflowSchema>;
export type UpdateWorkflowInput = z.infer<typeof updateWorkflowSchema>;
export type WorkflowConditions = z.infer<typeof workflowConditionsSchema>;
