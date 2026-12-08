import type { Prisma } from "../../generated/client.js";
import { AppError } from "../../errors/app-error.js";
import { workflowRepository } from "./workflow.repository.js";
import type { CreateWorkflowInput, UpdateWorkflowInput } from "./workflow.schemas.js";

export const workflowService = {
  create(
    organizationId: string,
    input: CreateWorkflowInput,
    transaction?: Prisma.TransactionClient
  ) {
    return workflowRepository.create(organizationId, input, transaction);
  },

  list(organizationId: string) {
    return workflowRepository.list(organizationId);
  },

  async update(
    organizationId: string,
    workflowId: string,
    input: UpdateWorkflowInput,
    transaction?: Prisma.TransactionClient
  ) {
    const workflow = await workflowRepository.update(organizationId, workflowId, input, transaction);
    if (!workflow) {
      throw new AppError("Workflow not found.", 404);
    }
    return workflow;
  },

  async delete(
    organizationId: string,
    workflowId: string,
    transaction?: Prisma.TransactionClient
  ) {
    const deleted = await workflowRepository.delete(organizationId, workflowId, transaction);
    if (!deleted) {
      throw new AppError("Workflow not found.", 404);
    }
  },

  listExecutions(organizationId: string, workflowId: string) {
    return workflowRepository.listExecutions(organizationId, workflowId);
  }
};
