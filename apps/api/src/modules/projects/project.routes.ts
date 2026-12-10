import { OrganizationRole } from "../../generated/client.js";
import { Router } from "express";
import { authenticate, requireOrganizationRole, requireProjectAccess } from "../../middleware/authenticate.js";
import { validateBody } from "../../middleware/validate-body.js";
import { milestoneRouter } from "./milestone.routes.js";
import { projectController } from "./project.controller.js";
import { taskRouter } from "../tasks/task.routes.js";
import {
  addProjectMemberSchema,
  createProjectSchema,
  updateProjectSchema
} from "./project.schemas.js";

const allOrganizationRoles = Object.values(OrganizationRole);
const projectManagers = [
  OrganizationRole.ORGANIZATION_OWNER,
  OrganizationRole.PROJECT_MANAGER
] as const;

export const projectRouter = Router({ mergeParams: true });

projectRouter.use(authenticate);
projectRouter.get(
  "/",
  requireOrganizationRole(...allOrganizationRoles),
  projectController.list
);
projectRouter.post(
  "/",
  requireOrganizationRole(...projectManagers),
  validateBody(createProjectSchema),
  projectController.create
);
projectRouter.use("/:projectId/milestones", milestoneRouter);
projectRouter.use("/:projectId/tasks", taskRouter);
projectRouter.get(
  "/:projectId/members",
  requireOrganizationRole(...projectManagers),
  requireProjectAccess,
  projectController.listMembers
);
projectRouter.put(
  "/:projectId/members",
  requireOrganizationRole(OrganizationRole.ORGANIZATION_OWNER),
  validateBody(addProjectMemberSchema),
  projectController.addMember
);
projectRouter.delete(
  "/:projectId/members/:userId",
  requireOrganizationRole(OrganizationRole.ORGANIZATION_OWNER),
  projectController.removeMember
);
projectRouter.get("/:projectId", requireProjectAccess, projectController.getById);
projectRouter.patch(
  "/:projectId",
  requireOrganizationRole(...projectManagers),
  validateBody(updateProjectSchema),
  projectController.update
);
projectRouter.delete(
  "/:projectId",
  requireOrganizationRole(...projectManagers),
  projectController.delete
);
