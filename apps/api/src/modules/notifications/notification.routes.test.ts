import { activeTestSession, testAccessToken } from "../../test/auth-fixtures.js";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { app } from "../../app.js";

const mocks = vi.hoisted(() => ({
  findMany: vi.fn(),
  count: vi.fn(),
  updateMany: vi.fn()
}));

vi.mock("../../db/prisma.js", () => ({
  prisma: {
    authSession: activeTestSession,
    notification: {
      findMany: mocks.findMany,
      count: mocks.count,
      updateMany: mocks.updateMany
    }
  }
}));

const secret = "worksphere-notification-test-secret-at-least-32";
const userId = "notification-user";
const organizationId = "notification-org";
const notificationId = "notification-1";

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("JWT_SECRET", secret);
  mocks.findMany.mockResolvedValue([]);
  mocks.count.mockResolvedValue(0);
  mocks.updateMany.mockResolvedValue({ count: 0 });
});

function authenticatedRequest(path: string) {
  const token = testAccessToken(secret, userId);
  return request(app).get(path).set("Authorization", `Bearer ${token}`);
}

describe("tenant-scoped notification API", () => {
  it("lists notifications only for the authenticated member and selected tenant", async () => {
    const response = await authenticatedRequest(
      `/api/v1/notifications?organizationId=${organizationId}&unreadOnly=true`
    );

    expect(response.status).toBe(200);
    expect(mocks.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          userId,
          organization: { memberships: { some: { userId } } },
          organizationId,
          readAt: null
        }
      })
    );
  });

  it("does not allow a user to mark another user's notification as read", async () => {
    const token = testAccessToken(secret, userId);
    const response = await request(app)
      .patch(`/api/v1/notifications/${notificationId}/read`)
      .set("Authorization", `Bearer ${token}`);

    expect(response.status).toBe(404);
    expect(mocks.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: notificationId,
          userId,
          organization: { memberships: { some: { userId } } }
        }
      })
    );
  });
});
