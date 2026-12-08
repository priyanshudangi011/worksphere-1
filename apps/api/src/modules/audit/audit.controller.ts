import type { Request, Response } from "express";
import { AppError } from "../../errors/app-error.js";
import { auditService } from "./audit.service.js";
import { auditQuerySchema } from "./audit.schemas.js";

export const auditController = {
  async list(request: Request, response: Response) {
    const organizationId = request.params.organizationId;
    if (typeof organizationId !== "string" || !organizationId) {
      throw new AppError("Organization is required.", 400);
    }

    const query = auditQuerySchema.parse(request.query);
    const result = await auditService.list(organizationId, query);
    response.status(200).json({
      ...result,
      pagination: {
        page: query.page,
        pageSize: query.pageSize,
        total: result.total
      }
    });
  }
};
