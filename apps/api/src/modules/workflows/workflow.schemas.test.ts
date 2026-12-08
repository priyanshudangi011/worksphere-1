import { describe, expect, it } from "vitest";
import { createWorkflowSchema, workflowConditionsSchema } from "./workflow.schemas.js";

describe("workflow input validation", () => {
  it("accepts only supported conditions and notification actions", () => {
    expect(workflowConditionsSchema.safeParse({ status: "DONE", priority: "HIGH" }).success).toBe(true);
    expect(workflowConditionsSchema.safeParse({ status: "DONE", script: "run arbitrary code" }).success).toBe(false);
    expect(createWorkflowSchema.safeParse({
      name: "Notify assignee",
      trigger: "TASK_CREATED",
      action: "NOTIFY_ASSIGNEE",
      actionConfig: { message: "A task was assigned." }
    }).success).toBe(true);
    expect(createWorkflowSchema.safeParse({
      name: "Unsafe action",
      trigger: "TASK_CREATED",
      action: "RUN_CODE"
    }).success).toBe(false);
  });
});
