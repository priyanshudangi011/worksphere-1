import { OrganizationRole } from "../../generated/client.js";
import { Router } from "express";
import { authenticate, requireOrganizationRole } from "../../middleware/authenticate.js";
import { validateBody } from "../../middleware/validate-body.js";
import { teamController } from "./team.controller.js";
import {
  addTeamMemberSchema,
  createTeamSchema,
  updateTeamSchema
} from "./team.schemas.js";

export const teamRouter = Router({ mergeParams: true });

teamRouter.use(authenticate);
teamRouter.get(
  "/",
  requireOrganizationRole(
    OrganizationRole.ORGANIZATION_OWNER,
    OrganizationRole.PROJECT_MANAGER,
    OrganizationRole.TEAM_MEMBER,
    OrganizationRole.AUDITOR
  ),
  teamController.list
);
teamRouter.post(
  "/",
  requireOrganizationRole(OrganizationRole.ORGANIZATION_OWNER),
  validateBody(createTeamSchema),
  teamController.create
);
teamRouter.patch(
  "/:teamId",
  requireOrganizationRole(OrganizationRole.ORGANIZATION_OWNER),
  validateBody(updateTeamSchema),
  teamController.update
);
teamRouter.delete(
  "/:teamId",
  requireOrganizationRole(OrganizationRole.ORGANIZATION_OWNER),
  teamController.delete
);
teamRouter.put(
  "/:teamId/members",
  requireOrganizationRole(OrganizationRole.ORGANIZATION_OWNER),
  validateBody(addTeamMemberSchema),
  teamController.addMember
);
teamRouter.delete(
  "/:teamId/members/:userId",
  requireOrganizationRole(OrganizationRole.ORGANIZATION_OWNER),
  teamController.removeMember
);
