import { OrganizationRole } from "../../generated/client.js";
import { Router } from "express";
import { authenticate, requireOrganizationRole } from "../../middleware/authenticate.js";
import { validateBody } from "../../middleware/validate-body.js";
import { invitationController } from "./invitation.controller.js";
import { acceptInvitationSchema, createInvitationSchema } from "./invitation.schemas.js";

export const organizationInvitationRouter = Router({ mergeParams: true });

organizationInvitationRouter.use(authenticate);
organizationInvitationRouter.post(
  "/",
  requireOrganizationRole(OrganizationRole.ORGANIZATION_OWNER),
  validateBody(createInvitationSchema),
  invitationController.create
);
organizationInvitationRouter.get(
  "/",
  requireOrganizationRole(OrganizationRole.ORGANIZATION_OWNER),
  invitationController.list
);
organizationInvitationRouter.post(
  "/:invitationId/resend",
  requireOrganizationRole(OrganizationRole.ORGANIZATION_OWNER),
  invitationController.resend
);
organizationInvitationRouter.delete(
  "/:invitationId",
  requireOrganizationRole(OrganizationRole.ORGANIZATION_OWNER),
  invitationController.revoke
);

export const invitationRouter = Router();

invitationRouter.post(
  "/accept",
  authenticate,
  validateBody(acceptInvitationSchema),
  invitationController.accept
);
