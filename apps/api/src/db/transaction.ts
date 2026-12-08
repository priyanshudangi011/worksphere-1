import type { Prisma } from "../generated/client.js";
import { prisma } from "./prisma.js";

export function withTransaction<T>(
  transaction: Prisma.TransactionClient | undefined,
  operation: (transaction: Prisma.TransactionClient) => Promise<T>
) {
  return transaction ? operation(transaction) : prisma.$transaction(operation);
}
