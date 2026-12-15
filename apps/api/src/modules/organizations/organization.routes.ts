import { OrganizationRole } from "../../generated/client.js";
import { Router } from "express";
import { authenticate, requireOrganizationRole } from "../../middleware/authenticate.js";
import { validateBody } from "../../middleware/validate-body.js";
import { organizationController } from "./organization.controller.js";
import { organizationInvitationRouter } from "../invitations/invitation.routes.js";
import { teamRouter } from "../teams/team.routes.js";
import { projectRouter } from "../projects/project.routes.js";
import { auditRouter } from "../audit/audit.routes.js";
import { workflowRouter } from "../workflows/workflow.routes.js";
import { analyticsRouter } from "../analytics/analytics.routes.js";
import { streamWorkspaceEvents } from "./workspace-events.js";
import {
  createOrganizationSchema,
  updateOrganizationSchema
} from "./organization.schemas.js";

const allOrganizationRoles = Object.values(OrganizationRole);

export const organizationRouter = Router();

organizationRouter.use(authenticate);
organizationRouter.post(
  "/",
  validateBody(createOrganizationSchema),
  organizationController.create
);
organizationRouter.get("/", organizationController.list);
organizationRouter.get(
  "/:organizationId/events",
  requireOrganizationRole(...allOrganizationRoles),
  streamWorkspaceEvents
);
organizationRouter.get(
  "/:organizationId/members",
  requireOrganizationRole(OrganizationRole.ORGANIZATION_OWNER),
  organizationController.listMembers
);
organizationRouter.delete(
  "/:organizationId/members/:userId",
  requireOrganizationRole(OrganizationRole.ORGANIZATION_OWNER),
  organizationController.removeMember
);
organizationRouter.get(
  "/:organizationId",
  requireOrganizationRole(...allOrganizationRoles),
  organizationController.getById
);
organizationRouter.patch(
  "/:organizationId",
  requireOrganizationRole(OrganizationRole.ORGANIZATION_OWNER),
  validateBody(updateOrganizationSchema),
  organizationController.update
);
organizationRouter.delete(
  "/:organizationId",
  requireOrganizationRole(OrganizationRole.ORGANIZATION_OWNER),
  organizationController.delete
);
organizationRouter.use("/:organizationId/teams", teamRouter);
organizationRouter.use("/:organizationId/invitations", organizationInvitationRouter);
organizationRouter.use("/:organizationId/projects", projectRouter);
organizationRouter.use("/:organizationId/audit-logs", auditRouter);
organizationRouter.use("/:organizationId/workflows", workflowRouter);
organizationRouter.use("/:organizationId/analytics", analyticsRouter);
