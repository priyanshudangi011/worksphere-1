import { OrganizationRole } from "../../generated/client.js";
import { Router } from "express";
import { authenticate, requireOrganizationRole } from "../../middleware/authenticate.js";
import { auditController } from "./audit.controller.js";

export const auditRouter = Router({ mergeParams: true });

auditRouter.use(authenticate);
auditRouter.get(
  "/",
  requireOrganizationRole(
    OrganizationRole.ORGANIZATION_OWNER,
    OrganizationRole.AUDITOR
  ),
  auditController.list
);
