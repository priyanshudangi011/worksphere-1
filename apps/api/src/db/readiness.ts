import { PrismaPg } from "@prisma/adapter-pg";

const probeTimeoutMs = 1_000;

// Keep readiness probes from occupying connections in the application pool.
const readinessAdapter = new PrismaPg({
  connectionString: process.env.DATABASE_URL,
  max: 1,
  allowExitOnIdle: true,
  connectionTimeoutMillis: probeTimeoutMs,
  query_timeout: probeTimeoutMs,
  statement_timeout: probeTimeoutMs
}).connect();

export async function probeDatabase(): Promise<void> {
  const adapter = await readinessAdapter;
  await adapter.queryRaw({ sql: "SELECT 1", args: [], argTypes: [] });
}
