import type { Prisma as PrismaTypes } from "../../generated/client.js";
import { prisma } from "../../db/prisma.js";
import { withTransaction } from "../../db/transaction.js";
import { Prisma } from "../../generated/client.js";
import type { CreateWorkflowInput, UpdateWorkflowInput } from "./workflow.schemas.js";

const workflowSelect = {
  id: true,
  organizationId: true,
  name: true,
  trigger: true,
  conditions: true,
  action: true,
  actionConfig: true,
  enabled: true,
  createdAt: true,
  updatedAt: true
} as const;

function toWorkflowData<T extends CreateWorkflowInput | UpdateWorkflowInput>(input: T) {
  const { conditions, actionConfig, ...fields } = input;
  return {
    ...fields,
    ...(conditions === undefined
      ? {}
      : { conditions: conditions === null ? Prisma.JsonNull : conditions }),
    ...(actionConfig === undefined
      ? {}
      : { actionConfig: actionConfig === null ? Prisma.JsonNull : actionConfig })
  };
}

export const workflowRepository = {
  create(
    organizationId: string,
    input: CreateWorkflowInput,
    tx?: PrismaTypes.TransactionClient
  ) {
    return (tx ?? prisma).workflowRule.create({
      data: { organizationId, ...toWorkflowData(input) },
      select: workflowSelect
    });
  },

  list(organizationId: string) {
    return prisma.workflowRule.findMany({
      where: { organizationId },
      select: workflowSelect,
      orderBy: { createdAt: "desc" }
    });
  },

  update(
    organizationId: string,
    workflowId: string,
    input: UpdateWorkflowInput,
    tx?: PrismaTypes.TransactionClient
  ) {
    return withTransaction(tx, async (transaction) => {
      const result = await transaction.workflowRule.updateMany({
        where: { id: workflowId, organizationId },
        data: toWorkflowData(input)
      });
      if (result.count === 0) {
        return null;
      }
      return transaction.workflowRule.findFirst({
        where: { id: workflowId, organizationId },
        select: workflowSelect
      });
    });
  },

  async delete(
    organizationId: string,
    workflowId: string,
    tx?: PrismaTypes.TransactionClient
  ) {
    const result = await (tx ?? prisma).workflowRule.deleteMany({
      where: { id: workflowId, organizationId }
    });
    return result.count > 0;
  },

  listExecutions(organizationId: string, workflowId: string) {
    return prisma.workflowExecution.findMany({
      where: { ruleId: workflowId, rule: { organizationId } },
      select: {
        id: true,
        ruleId: true,
        eventKey: true,
        status: true,
        result: true,
        error: true,
        createdAt: true,
        completedAt: true
      },
      orderBy: { createdAt: "desc" },
      take: 100
    });
  }
};
