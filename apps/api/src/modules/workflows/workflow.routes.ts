import { OrganizationRole } from "../../generated/client.js";
import { Router } from "express";
import { authenticate, requireOrganizationRole } from "../../middleware/authenticate.js";
import { validateBody } from "../../middleware/validate-body.js";
import { workflowController } from "./workflow.controller.js";
import { createWorkflowSchema, updateWorkflowSchema } from "./workflow.schemas.js";

export const workflowRouter = Router({ mergeParams: true });

workflowRouter.use(authenticate);
workflowRouter.get(
  "/",
  requireOrganizationRole(OrganizationRole.ORGANIZATION_OWNER, OrganizationRole.PROJECT_MANAGER),
  workflowController.list
);
workflowRouter.post(
  "/",
  requireOrganizationRole(OrganizationRole.ORGANIZATION_OWNER),
  validateBody(createWorkflowSchema),
  workflowController.create
);
workflowRouter.patch(
  "/:workflowId",
  requireOrganizationRole(OrganizationRole.ORGANIZATION_OWNER),
  validateBody(updateWorkflowSchema),
  workflowController.update
);
workflowRouter.delete(
  "/:workflowId",
  requireOrganizationRole(OrganizationRole.ORGANIZATION_OWNER),
  workflowController.delete
);
workflowRouter.get(
  "/:workflowId/executions",
  requireOrganizationRole(OrganizationRole.ORGANIZATION_OWNER),
  workflowController.listExecutions
);
