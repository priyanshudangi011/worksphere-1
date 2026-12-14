import type { Request, Response } from "express";
import { AppError } from "../../errors/app-error.js";
import { analyticsService } from "./analytics.service.js";

export const analyticsController = {
  async summary(request: Request, response: Response) {
    const organizationId = request.params.organizationId;
    if (typeof organizationId !== "string" || !organizationId) {
      throw new AppError("Organization is required.", 400);
    }
    if (!request.auth) {
      throw new AppError("Authentication required.", 401);
    }
    const summary = await analyticsService.getOrganizationSummary(
      organizationId,
      request.auth.organizationRole === "TEAM_MEMBER" ? request.auth.userId : undefined
    );
    response.status(200).json({ summary });
  }
};
