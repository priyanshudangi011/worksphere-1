import { createHash } from "node:crypto";
import { activeTestSession, testAccessToken } from "../../test/auth-fixtures.js";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { app } from "../../app.js";
import { InvitationStatus, OrganizationRole } from "../../generated/client.js";

const mocks = vi.hoisted(() => ({
  membershipFindUnique: vi.fn(),
  invitationCreate: vi.fn(),
  invitationFindUnique: vi.fn(),
  invitationUpdateMany: vi.fn(),
  invitationFindMany: vi.fn(),
  transactionInvitationFindFirst: vi.fn(),
  userFindUnique: vi.fn(),
  auditCreate: vi.fn(),
  transaction: vi.fn(),
  transactionMembershipFindUnique: vi.fn(),
  transactionInvitationUpdateMany: vi.fn(),
  transactionMembershipCreate: vi.fn(),
  enqueueDomainEvent: vi.fn(),
  sendInvitationEmail: vi.fn(),
  ResendApiResponseError: class extends Error {
    constructor(
      readonly resendErrorName: string,
      readonly resendErrorMessage: string,
      readonly statusCode?: number
    ) {
      super(resendErrorMessage);
      this.name = "ResendApiResponseError";
    }
  }
}));

vi.mock("./invitation-email.service.js", () => ({
  ResendApiResponseError: mocks.ResendApiResponseError,
  invitationEmailService: { send: mocks.sendInvitationEmail }
}));

vi.mock("../../jobs/domain-queue.js", () => ({
  enqueueDomainEvent: mocks.enqueueDomainEvent
}));

vi.mock("../../db/prisma.js", () => ({
  prisma: {
    authSession: activeTestSession,
    organizationMembership: { findUnique: mocks.membershipFindUnique },
    invitation: {
      create: mocks.invitationCreate,
      findUnique: mocks.invitationFindUnique,
      updateMany: mocks.invitationUpdateMany,
      findMany: mocks.invitationFindMany
    },
    user: { findUnique: mocks.userFindUnique },
    auditLog: { create: mocks.auditCreate },
    $transaction: mocks.transaction
  }
}));

const secret = "worksphere-invitation-test-secret-at-least-32";
const organizationId = "invite-org-1";
const ownerId = "invite-owner";
const invitePath = `/api/v1/organizations/${organizationId}/invitations`;

function token(userId = ownerId) {
  return testAccessToken(secret, userId);
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("JWT_SECRET", secret);
  mocks.membershipFindUnique.mockResolvedValue({
    role: OrganizationRole.ORGANIZATION_OWNER
  });
  mocks.auditCreate.mockResolvedValue({ id: "audit-1" });
  mocks.enqueueDomainEvent.mockResolvedValue({});
  mocks.sendInvitationEmail.mockResolvedValue("sent");
  mocks.invitationUpdateMany.mockResolvedValue({ count: 0 });
  mocks.invitationFindMany.mockResolvedValue([]);
  mocks.transactionInvitationUpdateMany.mockResolvedValue({ count: 0 });
  mocks.transaction.mockImplementation((callback) => callback({
    organizationMembership: {
      findUnique: mocks.transactionMembershipFindUnique,
      create: mocks.transactionMembershipCreate
    },
    invitation: {
      create: mocks.invitationCreate,
      findUnique: mocks.invitationFindUnique,
      findFirst: mocks.transactionInvitationFindFirst,
      updateMany: mocks.transactionInvitationUpdateMany
    },
    user: { findUnique: mocks.userFindUnique },
    auditLog: { create: mocks.auditCreate }
  }));
});

it("expires a stale pending invitation before creating its replacement", async () => {
  mocks.transactionInvitationUpdateMany.mockResolvedValueOnce({ count: 1 });
  mocks.invitationCreate.mockImplementation(async ({ data }) => ({
    id: "invitation-recreated",
    email: data.email,
    role: data.role,
    status: InvitationStatus.PENDING,
    expiresAt: data.expiresAt,
    organizationId: data.organizationId,
    createdAt: new Date(),
    organization: { name: "Design" }
  }));

  const response = await request(app)
    .post(invitePath)
    .set("Authorization", `Bearer ${token()}`)
    .send({ email: "member@example.com", role: "TEAM_MEMBER" });

  expect(response.status).toBe(201);
  expect(mocks.transactionInvitationUpdateMany).toHaveBeenCalledWith({
    where: {
      organizationId,
      email: "member@example.com",
      status: InvitationStatus.PENDING,
      expiresAt: { lte: expect.any(Date) }
    },
    data: { status: InvitationStatus.EXPIRED }
  });
  expect(mocks.invitationCreate).toHaveBeenCalledOnce();
});

it("returns a safe conflict when an active invitation already exists", async () => {
  const { Prisma } = await import("../../generated/client.js");
  mocks.invitationCreate.mockRejectedValue(
    new Prisma.PrismaClientKnownRequestError("database detail", {
      code: "P2002",
      clientVersion: "test",
      meta: { target: ["organizationId", "email"] }
    })
  );

  const response = await request(app)
    .post(invitePath)
    .set("Authorization", `Bearer ${token()}`)
    .send({ email: "member@example.com", role: "TEAM_MEMBER" });

  expect(response.status).toBe(409);
  expect(response.body.error.message).toBe("An active invitation already exists for this email.");
  expect(JSON.stringify(response.body)).not.toContain("database detail");
});

it("revokes a pending invitation and then allows a fresh invitation for the same email", async () => {
  mocks.transactionInvitationUpdateMany.mockResolvedValueOnce({ count: 1 });
  const revokeResponse = await request(app)
    .delete(`${invitePath}/invitation-old`)
    .set("Authorization", `Bearer ${token()}`);

  expect(revokeResponse.status).toBe(204);
  mocks.invitationCreate.mockImplementation(async ({ data }) => ({
    id: "invitation-new",
    email: data.email,
    role: data.role,
    status: InvitationStatus.PENDING,
    expiresAt: data.expiresAt,
    organizationId: data.organizationId,
    createdAt: new Date(),
    organization: { name: "Design" }
  }));
  const createResponse = await request(app)
    .post(invitePath)
    .set("Authorization", `Bearer ${token()}`)
    .send({ email: "member@example.com", role: "TEAM_MEMBER" });

  expect(createResponse.status).toBe(201);
  expect(createResponse.body.invitation.id).toBe("invitation-new");
});

it("resends a pending invitation with a rotated token and renewed expiry", async () => {
  const oldSentAt = new Date(Date.now() - 2 * 60 * 1000);
  mocks.transactionInvitationFindFirst.mockResolvedValue({
    id: "invitation-resend",
    lastSentAt: oldSentAt
  });
  mocks.transactionInvitationUpdateMany.mockResolvedValueOnce({ count: 0 }).mockResolvedValueOnce({ count: 1 });
  mocks.invitationFindUnique.mockResolvedValue({
    id: "invitation-resend",
    email: "member@example.com",
    role: OrganizationRole.TEAM_MEMBER,
    status: InvitationStatus.PENDING,
    expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    organizationId,
    createdAt: new Date(),
    organization: { name: "Design" }
  });

  const response = await request(app)
    .post(`${invitePath}/invitation-resend/resend`)
    .set("Authorization", `Bearer ${token()}`);

  expect(response.status).toBe(200);
  expect(response.body.invitationToken).toMatch(/^[A-Za-z0-9_-]{40,100}$/);
  expect(mocks.transactionInvitationUpdateMany.mock.calls[1][0].data.tokenHash)
    .not.toBe(response.body.invitationToken);
  expect(mocks.transactionInvitationUpdateMany.mock.calls[1][0].data.expiresAt.getTime())
    .toBeGreaterThan(Date.now());
  expect(mocks.sendInvitationEmail).toHaveBeenCalledWith(
    expect.objectContaining({ email: "member@example.com", token: response.body.invitationToken })
  );
  expect(response.body.emailDelivery).toBe("sent");
});

it("reports resend email failures without failing the invitation lifecycle", async () => {
  mocks.transactionInvitationFindFirst.mockResolvedValue({
    id: "invitation-email-failure",
    lastSentAt: new Date(Date.now() - 2 * 60 * 1000)
  });
  mocks.transactionInvitationUpdateMany.mockResolvedValueOnce({ count: 0 }).mockResolvedValueOnce({ count: 1 });
  mocks.invitationFindUnique.mockResolvedValue({
    id: "invitation-email-failure",
    email: "member@example.com",
    role: OrganizationRole.TEAM_MEMBER,
    status: InvitationStatus.PENDING,
    expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    organizationId,
    createdAt: new Date(),
    organization: { name: "Design" }
  });
  mocks.sendInvitationEmail.mockRejectedValue(new Error("provider internal detail"));
  const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});

  const response = await request(app)
    .post(`${invitePath}/invitation-email-failure/resend`)
    .set("Authorization", `Bearer ${token()}`);

  expect(response.status).toBe(200);
  expect(response.body.emailDelivery).toBe("failed");
  expect(JSON.stringify(response.body)).not.toContain("provider internal detail");
  expect(errorLog).toHaveBeenCalledWith("Invitation email delivery failed.", {
    errorName: "Error"
  });
});

it("rate limits invitation resends", async () => {
  mocks.transactionInvitationFindFirst.mockResolvedValue({
    id: "invitation-recent",
    lastSentAt: new Date()
  });

  const response = await request(app)
    .post(`${invitePath}/invitation-recent/resend`)
    .set("Authorization", `Bearer ${token()}`);

  expect(response.status).toBe(429);
  expect(response.body.error.message).toBe("Please wait before resending this invitation.");
  expect(mocks.sendInvitationEmail).not.toHaveBeenCalled();
});

it("expires an expired invitation instead of resending it", async () => {
  mocks.transactionInvitationUpdateMany.mockResolvedValueOnce({ count: 1 });

  const response = await request(app)
    .post(`${invitePath}/invitation-expired/resend`)
    .set("Authorization", `Bearer ${token()}`);

  expect(response.status).toBe(410);
  expect(response.body.error.message).toBe("Invitation has expired.");
  expect(mocks.transactionInvitationUpdateMany).toHaveBeenCalledWith(
    expect.objectContaining({
      where: expect.objectContaining({
        id: "invitation-expired",
        status: InvitationStatus.PENDING,
        expiresAt: { lte: expect.any(Date) }
      }),
      data: { status: InvitationStatus.EXPIRED }
    })
  );
  expect(mocks.sendInvitationEmail).not.toHaveBeenCalled();
});

it("restricts resend to organization owners", async () => {
  mocks.membershipFindUnique.mockResolvedValue({ role: OrganizationRole.TEAM_MEMBER });

  const response = await request(app)
    .post(`${invitePath}/invitation-1/resend`)
    .set("Authorization", `Bearer ${token()}`);

  expect(response.status).toBe(403);
  expect(mocks.transaction).not.toHaveBeenCalled();
});

it("marks an expired pending invitation expired when it is listed", async () => {
  const response = await request(app)
    .get(invitePath)
    .set("Authorization", `Bearer ${token()}`);

  expect(response.status).toBe(200);
  expect(mocks.invitationUpdateMany).toHaveBeenCalledWith({
    where: {
      organizationId,
      status: InvitationStatus.PENDING,
      expiresAt: { lte: expect.any(Date) }
    },
    data: { status: InvitationStatus.EXPIRED }
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("organization invitation API", () => {
  it("creates a one-time invitation token but stores only its hash", async () => {
    mocks.invitationCreate.mockImplementation(async ({ data, select }) => ({
      id: "invitation-1",
      email: data.email,
      role: data.role,
      status: InvitationStatus.PENDING,
      expiresAt: data.expiresAt,
      organizationId: data.organizationId,
      createdAt: new Date(),
      organization: { name: "Design" }
    }));

    const response = await request(app)
      .post(invitePath)
      .set("Authorization", `Bearer ${token()}`)
      .send({ email: " MEMBER@EXAMPLE.COM ", role: "TEAM_MEMBER" });

    expect(response.status).toBe(201);
    expect(response.body.invitation.email).toBe("member@example.com");
    expect(response.body.invitationToken).toMatch(/^[A-Za-z0-9_-]{40,100}$/);
    expect(mocks.invitationCreate.mock.calls[0][0].data.tokenHash).not.toBe(
      response.body.invitationToken
    );
    expect(response.body.invitation.tokenHash).toBeUndefined();
    expect(response.body.emailDelivery).toBe("sent");
    expect(mocks.sendInvitationEmail).toHaveBeenCalledWith(
      expect.objectContaining({ organizationName: "Design" })
    );
    expect(mocks.enqueueDomainEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "invitation.created",
        organizationId,
        invitationId: "invitation-1"
      }),
      expect.any(Object)
    );
  });

  it("logs safe Resend rejection details when invitation delivery fails", async () => {
    mocks.invitationCreate.mockImplementation(async ({ data }) => ({
      id: "invitation-1",
      email: data.email,
      role: data.role,
      status: InvitationStatus.PENDING,
      expiresAt: data.expiresAt,
      organizationId: data.organizationId,
      createdAt: new Date(),
      organization: { name: "Design" }
    }));
    mocks.sendInvitationEmail.mockRejectedValue(
      new mocks.ResendApiResponseError(
        "validation_error",
        "Rejected request [REDACTED]",
        422
      )
    );
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});

    const response = await request(app)
      .post(invitePath)
      .set("Authorization", `Bearer ${token()}`)
      .send({ email: "member@example.com", role: "TEAM_MEMBER" });

    expect(response.status).toBe(201);
    expect(response.body.emailDelivery).toBe("failed");
    expect(errorLog).toHaveBeenCalledWith("Invitation email delivery failed.", {
      errorName: "validation_error",
      errorMessage: "Rejected request [REDACTED]",
      statusCode: 422
    });
  });

  it("accepts an invitation only for the matching signed-in email", async () => {
    const invitation = {
      id: "invitation-2",
      email: "member@example.com",
      role: OrganizationRole.TEAM_MEMBER,
      status: InvitationStatus.PENDING,
      expiresAt: new Date(Date.now() + 60_000),
      organizationId,
      organization: { id: organizationId, name: "Design", slug: "design" }
    };
    mocks.invitationFindUnique.mockResolvedValue(invitation);
    mocks.userFindUnique.mockResolvedValue({ email: "member@example.com" });
    mocks.transactionMembershipFindUnique.mockResolvedValue(null);
    mocks.transactionInvitationUpdateMany.mockResolvedValue({ count: 1 });
    mocks.transactionMembershipCreate.mockResolvedValue({});

    const response = await request(app)
      .post("/api/v1/invitations/accept")
      .set("Authorization", `Bearer ${token("member-user")}`)
      .send({ token: "A".repeat(43) });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      organization: invitation.organization,
      role: OrganizationRole.TEAM_MEMBER
    });
    expect(mocks.transactionMembershipCreate).toHaveBeenCalledWith({
      data: {
        organizationId,
        userId: "member-user",
        role: OrganizationRole.TEAM_MEMBER
      }
    });
  });

  it("does not accept an invitation for a different account email", async () => {
    mocks.invitationFindUnique.mockResolvedValue({
      id: "invitation-3",
      email: "different@example.com",
      role: OrganizationRole.TEAM_MEMBER,
      status: InvitationStatus.PENDING,
      expiresAt: new Date(Date.now() + 60_000),
      organizationId,
      organization: { id: organizationId, name: "Design", slug: "design" }
    });
    mocks.userFindUnique.mockResolvedValue({ email: "member@example.com" });

    const response = await request(app)
      .post("/api/v1/invitations/accept")
      .set("Authorization", `Bearer ${token("member-user")}`)
      .send({ token: "B".repeat(43) });

    expect(response.status).toBe(404);
    expect(mocks.transaction).toHaveBeenCalledOnce();
    expect(mocks.transactionInvitationUpdateMany).not.toHaveBeenCalled();
    expect(mocks.transactionMembershipCreate).not.toHaveBeenCalled();
  });

  it("rejects a token rotated after the invitation was read", async () => {
    const originalToken = "D".repeat(43);
    const originalHash = createHash("sha256").update(originalToken).digest("hex");
    const rotatedHash = createHash("sha256").update("E".repeat(43)).digest("hex");
    mocks.invitationFindUnique.mockResolvedValue({
      id: "invitation-rotated",
      email: "member@example.com",
      role: OrganizationRole.TEAM_MEMBER,
      status: InvitationStatus.PENDING,
      expiresAt: new Date(Date.now() + 60_000),
      organizationId
    });
    mocks.userFindUnique.mockResolvedValue({ email: "member@example.com" });
    mocks.transactionMembershipFindUnique.mockResolvedValue(null);
    mocks.transactionInvitationUpdateMany.mockImplementation(async ({ where }) => ({
      count: where.tokenHash === undefined || where.tokenHash === rotatedHash ? 1 : 0
    }));

    const response = await request(app)
      .post("/api/v1/invitations/accept")
      .set("Authorization", `Bearer ${token("member-user")}`)
      .send({ token: originalToken });

    expect(response.status).toBe(404);
    expect(mocks.transactionInvitationUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ tokenHash: originalHash }) })
    );
    expect(mocks.transactionMembershipCreate).not.toHaveBeenCalled();
  });

  it("marks an expired invitation as EXPIRED when acceptance is attempted", async () => {
    mocks.invitationFindUnique.mockResolvedValue({
      id: "invitation-expired-accept",
      email: "member@example.com",
      role: OrganizationRole.TEAM_MEMBER,
      status: InvitationStatus.PENDING,
      expiresAt: new Date(Date.now() - 60_000),
      organizationId,
      organization: { id: organizationId, name: "Design", slug: "design" }
    });
    mocks.userFindUnique.mockResolvedValue({ email: "member@example.com" });
    mocks.transactionInvitationUpdateMany.mockResolvedValueOnce({ count: 1 });

    const response = await request(app)
      .post("/api/v1/invitations/accept")
      .set("Authorization", `Bearer ${token("member-user")}`)
      .send({ token: "C".repeat(43) });

    expect(response.status).toBe(410);
    expect(response.body.error.message).toBe("Invitation has expired.");
    expect(mocks.transactionInvitationUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: "invitation-expired-accept",
          status: InvitationStatus.PENDING,
          expiresAt: { lte: expect.any(Date) }
        }),
        data: { status: InvitationStatus.EXPIRED }
      })
    );
    expect(mocks.transactionMembershipCreate).not.toHaveBeenCalled();
    expect(mocks.auditCreate).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ action: "invitation.expired" }) })
    );
  });

  it("returns 410 without writing another expiration audit event for an already expired invitation", async () => {
    mocks.invitationFindUnique.mockResolvedValue({ status: InvitationStatus.EXPIRED, email: "member@example.com" });
    mocks.userFindUnique.mockResolvedValue({ email: "member@example.com" });

    const response = await request(app)
      .post("/api/v1/invitations/accept")
      .set("Authorization", `Bearer ${token("member-user")}`)
      .send({ token: "F".repeat(43) });

    expect(response.status).toBe(410);
    expect(mocks.transactionInvitationUpdateMany).not.toHaveBeenCalled();
    expect(mocks.auditCreate).not.toHaveBeenCalled();
  });

  it.each([InvitationStatus.PENDING, InvitationStatus.EXPIRED])(
    "keeps expired invitations with status %s unavailable to a mismatched recipient", async status => {
      mocks.invitationFindUnique.mockResolvedValue({
        id: "invitation-other-recipient",
        email: "different@example.com",
        status,
        expiresAt: new Date(Date.now() - 60_000),
        organizationId
      });
      mocks.userFindUnique.mockResolvedValue({ email: "member@example.com" });
      mocks.transactionInvitationUpdateMany.mockResolvedValue({ count: 1 });

      const response = await request(app)
        .post("/api/v1/invitations/accept")
        .set("Authorization", `Bearer ${token("member-user")}`)
        .send({ token: "G".repeat(43) });

      expect(response.status).toBe(404);
      expect(response.body.error.message).toBe("Invitation is invalid or unavailable.");
      expect(mocks.transactionInvitationUpdateMany).not.toHaveBeenCalled();
      expect(mocks.transactionMembershipCreate).not.toHaveBeenCalled();
      expect(mocks.auditCreate).not.toHaveBeenCalled();
    }
  );
});
