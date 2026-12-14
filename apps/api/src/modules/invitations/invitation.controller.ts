import type { Request, Response } from "express";
import { AppError } from "../../errors/app-error.js";
import { auditedMutation } from "../audit/audited-mutation.js";
import {
  invitationEmailService,
  ResendApiResponseError
} from "./invitation-email.service.js";
import { invitationService } from "./invitation.service.js";

function getParam(request: Request, key: string) {
  const value = request.params[key];
  if (typeof value !== "string" || !value) {
    throw new AppError(`${key} is required.`, 400);
  }
  return value;
}

function getUserId(request: Request) {
  if (!request.auth) {
    throw new AppError("Authentication required.", 401);
  }
  return request.auth.userId;
}

async function sendInvitationEmail(input: {
  email: string;
  organizationName: string;
  role: string;
  token: string;
}) {
  try {
    return await invitationEmailService.send(input);
  } catch (error) {
    if (error instanceof ResendApiResponseError) {
      console.error("Invitation email delivery failed.", {
        errorName: error.resendErrorName,
        errorMessage: error.resendErrorMessage,
        ...(error.statusCode !== undefined ? { statusCode: error.statusCode } : {})
      });
    } else {
      console.error("Invitation email delivery failed.", {
        errorName: error instanceof Error ? error.name : "UnknownError"
      });
    }
    return "failed" as const;
  }
}

export const invitationController = {
  async create(request: Request, response: Response) {
    const organizationId = getParam(request, "organizationId");
    const userId = getUserId(request);
    const result = await auditedMutation(
      (transaction) => invitationService.create(organizationId, userId, request.body, transaction),
      (value) => ({
        organizationId,
        actorId: userId,
        action: "invitation.created",
        resourceType: "invitation",
        resourceId: value.invitation.id,
        metadata: { role: value.invitation.role }
      }),
      (value) => ({
        type: "invitation.created",
        eventKey: `invitation-created-${value.invitation.id}`,
        organizationId,
        actorId: userId,
        invitationId: value.invitation.id,
        email: value.invitation.email,
        role: value.invitation.role
      })
    );
    const emailDelivery = await sendInvitationEmail({
      email: result.invitation.email,
      organizationName: result.organizationName,
      role: result.invitation.role,
      token: result.token
    });
    response.status(201).json({
      invitation: result.invitation,
      invitationToken: result.token,
      emailDelivery
    });
  },

  async list(request: Request, response: Response) {
    const invitations = await invitationService.list(getParam(request, "organizationId"));
    response.status(200).json({ invitations });
  },

  async revoke(request: Request, response: Response) {
    const organizationId = getParam(request, "organizationId");
    const invitationId = getParam(request, "invitationId");
    const userId = getUserId(request);
    await auditedMutation(
      (transaction) => invitationService.revoke(
        organizationId,
        invitationId,
        userId,
        transaction
      ),
      () => ({
        organizationId,
        actorId: userId,
        action: "invitation.revoked",
        resourceType: "invitation",
        resourceId: invitationId
      })
    );
    response.status(204).end();
  },

  async resend(request: Request, response: Response) {
    const organizationId = getParam(request, "organizationId");
    const invitationId = getParam(request, "invitationId");
    const userId = getUserId(request);
    const result = await auditedMutation(
      (transaction) => invitationService.resend(
        organizationId,
        invitationId,
        userId,
        transaction
      ),
      (value) => ({
        organizationId,
        actorId: userId,
        action: value.kind === "expired" ? "invitation.expired" : "invitation.resent",
        resourceType: "invitation",
        resourceId: invitationId
      })
    );
    if (result.kind === "expired") {
      throw new AppError("Invitation has expired.", 410);
    }

    const emailDelivery = await sendInvitationEmail({
      email: result.invitation.email,
      organizationName: result.organizationName,
      role: result.invitation.role,
      token: result.token
    });
    response.status(200).json({
      invitation: result.invitation,
      invitationToken: result.token,
      emailDelivery
    });
  },

  async accept(request: Request, response: Response) {
    const userId = getUserId(request);
    const result = await auditedMutation(
      (transaction) => invitationService.accept(request.body, userId, transaction),
      (value) => ({
        organizationId: value.kind === "expired" ? value.organizationId : value.organization.id,
        actorId: userId,
        action: value.kind === "expired" ? "invitation.expired" : "invitation.accepted",
        resourceType: value.kind === "expired" ? "invitation" : "organization_membership",
        resourceId: value.kind === "expired"
          ? value.invitationId
          : `${value.organization.id}:${userId}`,
        ...(value.kind === "accepted" ? { metadata: { role: value.role } } : {})
      })
    );
    if (result.kind === "expired") {
      throw new AppError("Invitation has expired.", 410);
    }
    response.status(200).json({ organization: result.organization, role: result.role });
  }
};
