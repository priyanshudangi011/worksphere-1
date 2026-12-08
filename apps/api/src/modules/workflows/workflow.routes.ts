import { OrganizationRole } from "../../generated/client.js";
import { Router } from "express";
import { authenticate, requireOrganizationRole } from "../../middleware/authenticate.js";
import { validateBody } from "../../middleware/validate-body.js";
import { workflowController } from "./workflow.controller.js";
import { createWorkflowSchema, updateWorkflowSchema } from "./workflow.schemas.js";

export const workflowRouter = Router({ mergeParams: true });

workflowRouter.use(authenticate);
workflowRouter.use(requireOrganizationRole(OrganizationRole.ORGANIZATION_OWNER));
workflowRouter.get("/", workflowController.list);
workflowRouter.post("/", validateBody(createWorkflowSchema), workflowController.create);
workflowRouter.patch("/:workflowId", validateBody(updateWorkflowSchema), workflowController.update);
workflowRouter.delete("/:workflowId", workflowController.delete);
workflowRouter.get("/:workflowId/executions", workflowController.listExecutions);
