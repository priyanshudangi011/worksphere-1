import { OrganizationRole } from "../../generated/client.js";
import { Router, type RequestHandler } from "express";
import express from "express";
import { AppError } from "../../errors/app-error.js";
import { requireOrganizationRole, requireProjectAccess, requireTaskAccess } from "../../middleware/authenticate.js";
import { validateBody } from "../../middleware/validate-body.js";
import {
  createAttachmentMetadataSchema,
  createCommentSchema,
  createTaskSchema,
  updateTaskSchema,
  updateTaskStatusSchema
} from "./task.schemas.js";
import { taskController } from "./task.controller.js";

const managers = [
  OrganizationRole.ORGANIZATION_OWNER,
  OrganizationRole.PROJECT_MANAGER
] as const;

const taskWriters: ReadonlySet<OrganizationRole> = new Set([
  ...managers,
  OrganizationRole.TEAM_MEMBER
]);

// Run after both resource checks. Project access resolves the role for this tenant.
const requireTaskWriter: RequestHandler = (request, _response, next) => {
  const role = request.auth?.organizationRole;
  if (!role || !taskWriters.has(role)) {
    return next(new AppError("Insufficient organization permissions.", 403));
  }
  next();
};

export const taskRouter = Router({ mergeParams: true });

taskRouter.get("/", requireProjectAccess, taskController.list);
taskRouter.post(
  "/",
  requireOrganizationRole(...managers),
  validateBody(createTaskSchema),
  taskController.create
);
taskRouter.patch(
  "/:taskId/status",
  requireProjectAccess,
  requireTaskAccess,
  requireTaskWriter,
  validateBody(updateTaskStatusSchema),
  taskController.updateStatus
);
taskRouter.get("/:taskId", requireProjectAccess, requireTaskAccess, taskController.getById);
taskRouter.get("/:taskId/parent-candidates", requireProjectAccess, requireTaskAccess,
  requireOrganizationRole(...managers), taskController.parentCandidates);
taskRouter.patch(
  "/:taskId",
  requireOrganizationRole(...managers),
  validateBody(updateTaskSchema),
  taskController.update
);
taskRouter.delete(
  "/:taskId",
  requireOrganizationRole(...managers),
  taskController.delete
);
taskRouter.get(
  "/:taskId/comments",
  requireProjectAccess,
  requireTaskAccess,
  taskController.listComments
);
taskRouter.post(
  "/:taskId/comments",
  requireProjectAccess,
  requireTaskAccess,
  requireTaskWriter,
  validateBody(createCommentSchema),
  taskController.createComment
);
taskRouter.get(
  "/:taskId/attachments",
  requireProjectAccess,
  requireTaskAccess,
  taskController.listAttachments
);
taskRouter.post(
  "/:taskId/attachments/metadata",
  requireProjectAccess,
  requireTaskAccess,
  requireTaskWriter,
  validateBody(createAttachmentMetadataSchema),
  taskController.createAttachmentMetadata
);
taskRouter.put(
  "/:taskId/attachments/:attachmentId/content",
  requireProjectAccess,
  requireTaskAccess,
  requireTaskWriter,
  express.raw({ type: "*/*", limit: "10mb" }),
  taskController.uploadAttachment
);
taskRouter.get(
  "/:taskId/attachments/:attachmentId/content",
  requireProjectAccess,
  requireTaskAccess,
  taskController.downloadAttachment
);
taskRouter.delete(
  "/:taskId/attachments/:attachmentId",
  requireProjectAccess,
  requireTaskAccess,
  requireTaskWriter,
  taskController.deleteAttachment
);
