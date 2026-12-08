import { OrganizationRole } from "../../generated/client.js";
import { Router } from "express";
import { authenticate, requireOrganizationRole } from "../../middleware/authenticate.js";
import { analyticsController } from "./analytics.controller.js";

export const analyticsRouter = Router({ mergeParams: true });

analyticsRouter.use(authenticate);
analyticsRouter.get(
  "/summary",
  requireOrganizationRole(...Object.values(OrganizationRole)),
  analyticsController.summary
);
