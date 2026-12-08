import jwt from "jsonwebtoken";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { app } from "../../app.js";
import { InvitationStatus, OrganizationRole } from "../../generated/client.js";

const mocks = vi.hoisted(() => ({
  membershipFindUnique: vi.fn(),
  invitationCreate: vi.fn(),
  invitationFindUnique: vi.fn(),
  userFindUnique: vi.fn(),
  auditCreate: vi.fn(),
  transaction: vi.fn(),
  transactionMembershipFindUnique: vi.fn(),
  transactionInvitationUpdateMany: vi.fn(),
  transactionMembershipCreate: vi.fn(),
  enqueueDomainEvent: vi.fn(),
  sendInvitationEmail: vi.fn()
}));

vi.mock("./invitation-email.service.js", () => ({
  invitationEmailService: { send: mocks.sendInvitationEmail }
}));

vi.mock("../../jobs/domain-queue.js", () => ({
  enqueueDomainEvent: mocks.enqueueDomainEvent
}));

vi.mock("../../db/prisma.js", () => ({
  prisma: {
    organizationMembership: { findUnique: mocks.membershipFindUnique },
    invitation: {
      create: mocks.invitationCreate,
      findUnique: mocks.invitationFindUnique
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
  return jwt.sign({}, secret, { subject: userId, expiresIn: "15m" });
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
  mocks.transaction.mockImplementation((callback) => callback({
    organizationMembership: {
      findUnique: mocks.transactionMembershipFindUnique,
      create: mocks.transactionMembershipCreate
    },
    invitation: {
      create: mocks.invitationCreate,
      findUnique: mocks.invitationFindUnique,
      updateMany: mocks.transactionInvitationUpdateMany
    },
    user: { findUnique: mocks.userFindUnique },
    auditLog: { create: mocks.auditCreate }
  }));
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
});
