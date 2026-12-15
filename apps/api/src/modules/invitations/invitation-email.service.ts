import { Resend } from "resend";
import { createHash } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

type InvitationEmailInput = {
  email: string;
  organizationName: string;
  role: string;
  token: string;
};

export class ResendApiResponseError extends Error {
  constructor(
    readonly resendErrorName: string,
    readonly resendErrorMessage: string,
    readonly statusCode?: number
  ) {
    super(resendErrorMessage);
    this.name = "ResendApiResponseError";
  }
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function sanitizeResendErrorText(value: string, sensitiveValues: string[]) {
  let sanitized = value;
  for (const sensitiveValue of sensitiveValues) {
    if (sensitiveValue) {
      sanitized = sanitized.split(sensitiveValue).join("[REDACTED]");
    }
  }

  return sanitized
    .replace(
      /(authorization\s*[:=]\s*)(?:(?:bearer|basic)\s+)?[^\s,;]+/gi,
      "$1[REDACTED]"
    )
    .replace(/\b(?:bearer|basic)\s+[^\s,;]+/gi, "[REDACTED]")
    .replace(/\b(?:re|sk)_[A-Za-z0-9_-]+\b/gi, "[REDACTED]");
}

export const invitationEmailService = {
  async send(input: InvitationEmailInput): Promise<"sent" | "not_configured"> {
    const apiKey = process.env.RESEND_API_KEY;
    if (!apiKey) {
      return "not_configured";
    }

    const invitationUrl = new URL("/accept-invitation", process.env.WEB_ORIGIN ?? "http://localhost:3000");
    invitationUrl.searchParams.set("token", input.token);
    const organizationName = escapeHtml(input.organizationName);
    const role = escapeHtml(input.role);
    const safeInvitationUrl = escapeHtml(invitationUrl.toString());

    const resend = new Resend(apiKey);
    // Resends rotate the token, so each deliberate resend gets a new key.
    const idempotencyKey = `invitation/${createHash("sha256").update(input.token).digest("hex")}`;
    const message = {
      from: process.env.EMAIL_FROM ?? "WorkSphere <no-reply@worksphere.local>",
      to: input.email,
      subject: `Invitation to join ${input.organizationName}`,
      text: `You have been invited to join ${input.organizationName} as ${input.role}. Accept the invitation: ${invitationUrl}`,
      html: `<p>You have been invited to join <strong>${organizationName}</strong> as ${role}.</p><p><a href="${safeInvitationUrl}">Accept invitation</a></p>`
    };

    const send = () => resend.emails.send(message, {
      idempotencyKey,
      signal: AbortSignal.timeout(2500)
    }).catch(() => null);
    const first = await send();
    const failure = first?.error;
    const retryable = !first || (failure && (
      (failure.statusCode == null && failure.name === "application_error") ||
      (typeof failure.statusCode === "number" && failure.statusCode >= 500 && failure.statusCode < 600) ||
      (failure.statusCode === 409 && failure.name === "concurrent_idempotent_requests")
    ));
    if (retryable) {
      await delay(150);
    }
    const response = retryable ? await send() : first;
    if (!response) {
      throw new Error("Resend invitation email request failed.");
    }

    if (response.error) {
      const sensitiveValues = [apiKey, input.token, encodeURIComponent(input.token), input.email, idempotencyKey];
      const errorName = sanitizeResendErrorText(response.error.name, sensitiveValues);
      const errorMessage = sanitizeResendErrorText(response.error.message, sensitiveValues);
      throw new ResendApiResponseError(
        errorName,
        errorMessage,
        typeof response.error.statusCode === "number" ? response.error.statusCode : undefined
      );
    }
    if (!response.data?.id) {
      throw new Error("Resend did not confirm invitation email delivery.");
    }

    return "sent";
  }
};
