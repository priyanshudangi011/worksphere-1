import { OrganizationRole } from "../../generated/client.js";
import { Router } from "express";
import { requireOrganizationRole, requireProjectAccess } from "../../middleware/authenticate.js";
import { validateBody } from "../../middleware/validate-body.js";
import { projectController } from "./project.controller.js";
import { createMilestoneSchema, updateMilestoneSchema } from "./project.schemas.js";

const managers = [
  OrganizationRole.ORGANIZATION_OWNER,
  OrganizationRole.PROJECT_MANAGER
] as const;

export const milestoneRouter = Router({ mergeParams: true });

milestoneRouter.get("/", requireProjectAccess, projectController.listMilestones);
milestoneRouter.post(
  "/",
  requireOrganizationRole(...managers),
  validateBody(createMilestoneSchema),
  projectController.createMilestone
);
milestoneRouter.patch(
  "/:milestoneId",
  requireOrganizationRole(...managers),
  validateBody(updateMilestoneSchema),
  projectController.updateMilestone
);
milestoneRouter.delete(
  "/:milestoneId",
  requireOrganizationRole(...managers),
  projectController.deleteMilestone
);
