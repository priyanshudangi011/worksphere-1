import { activeTestSession, testAccessToken } from "../test/auth-fixtures.js";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { app } from "../app.js";
import { PlatformRole } from "../generated/client.js";

const mocks = vi.hoisted(() => ({
  userFindUnique: vi.fn(),
  userFindMany: vi.fn(),
  userCount: vi.fn(),
  organizationFindMany: vi.fn(),
  organizationCount: vi.fn(),
  projectCount: vi.fn(),
  taskCount: vi.fn(),
  outboxFindMany: vi.fn(),
  outboxGroupBy: vi.fn(),
  outboxUpdateMany: vi.fn(),
  queueGetJobCounts: vi.fn()
}));

vi.mock("../db/prisma.js", () => ({
  prisma: {
    authSession: activeTestSession,
    user: {
      findUnique: mocks.userFindUnique,
      findMany: mocks.userFindMany,
      count: mocks.userCount
    },
    organization: {
      findMany: mocks.organizationFindMany,
      count: mocks.organizationCount
    },
    project: { count: mocks.projectCount },
    task: { count: mocks.taskCount },
    domainEventOutbox: {
      findMany: mocks.outboxFindMany,
      groupBy: mocks.outboxGroupBy,
      updateMany: mocks.outboxUpdateMany
    }
  }
}));

vi.mock("../jobs/domain-queue.js", () => ({
  getDomainQueue: () => ({ getJobCounts: mocks.queueGetJobCounts })
}));

const secret = "worksphere-admin-test-secret-at-least-32-characters";
const userId = "platform-admin";

function adminRequest(path: string) {
  const token = testAccessToken(secret, userId);
  return request(app).get(`/api/v1/admin${path}`).set("Authorization", `Bearer ${token}`);
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("JWT_SECRET", secret);
  mocks.userFindUnique.mockResolvedValue({ platformRole: PlatformRole.PLATFORM_ADMIN });
  mocks.userCount.mockResolvedValue(0);
  mocks.organizationCount.mockResolvedValue(0);
  mocks.projectCount.mockResolvedValue(0);
  mocks.taskCount.mockResolvedValue(0);
  mocks.userFindMany.mockResolvedValue([]);
  mocks.organizationFindMany.mockResolvedValue([]);
  mocks.outboxFindMany.mockResolvedValue([]);
  mocks.outboxGroupBy.mockResolvedValue([]);
  mocks.queueGetJobCounts.mockResolvedValue({});
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("platform admin API", () => {
  it("returns platform-wide summary counts", async () => {
    mocks.userCount.mockResolvedValue(14);
    mocks.organizationCount.mockResolvedValue(3);
    mocks.projectCount.mockResolvedValue(8);
    mocks.taskCount.mockResolvedValue(21);

    const response = await adminRequest("/summary");

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ users: 14, organizations: 3, projects: 8, tasks: 21 });
  });

  it("returns paginated organization metadata without crossing into mutation APIs", async () => {
    mocks.organizationFindMany.mockResolvedValue([]);
    mocks.organizationCount.mockResolvedValue(31);

    const response = await adminRequest("/organizations?page=2&pageSize=10&search=design");

    expect(response.status).toBe(200);
    expect(response.body.pagination).toEqual({ page: 2, pageSize: 10, total: 31 });
    expect(mocks.organizationFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          OR: [
            { name: { contains: "design", mode: "insensitive" } },
            { slug: { contains: "design", mode: "insensitive" } }
          ]
        },
        skip: 10,
        take: 10
      })
    );
  });

  it("returns only safe paginated user fields", async () => {
    mocks.userFindMany.mockResolvedValue([]);

    const response = await adminRequest("/users");

    expect(response.status).toBe(200);
    expect(mocks.userFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        select: {
          id: true,
          name: true,
          email: true,
          platformRole: true,
          createdAt: true,
          _count: { select: { memberships: true } }
        },
        skip: 0,
        take: 25
      })
    );
    expect(mocks.userFindMany.mock.calls[0]?.[0].select).not.toHaveProperty("passwordHash");
  });

  it("lists only failed outbox events for retry operations", async () => {
    mocks.outboxFindMany.mockResolvedValue([]);

    const response = await adminRequest("/jobs/outbox/failed");

    expect(response.status).toBe(200);
    expect(mocks.outboxFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { status: "FAILED" },
        take: 50
      })
    );
  });

  it("rejects non-admin users before returning platform data", async () => {
    mocks.userFindUnique.mockResolvedValue({ platformRole: PlatformRole.USER });

    const response = await adminRequest("/summary");

    expect(response.status).toBe(403);
    expect(mocks.userCount).not.toHaveBeenCalled();
  });
});
