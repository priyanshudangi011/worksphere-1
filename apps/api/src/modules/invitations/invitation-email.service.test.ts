import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  resendConstructor: vi.fn(),
  send: vi.fn()
}));

vi.mock("resend", () => ({
  Resend: class {
    emails = { send: mocks.send };

    constructor(apiKey: string) {
      mocks.resendConstructor(apiKey);
    }
  }
}));

import { invitationEmailService } from "./invitation-email.service.js";

const invitation = {
  email: "member@example.com",
  organizationName: "<Design & Co>",
  role: "TEAM_MEMBER",
  token: "token&value=1"
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("RESEND_API_KEY", "re_test_secret");
  vi.stubEnv("WEB_ORIGIN", "https://worksphere.example");
  vi.stubEnv("EMAIL_FROM", "WorkSphere <invites@example.com>");
  mocks.send.mockResolvedValue({ data: { id: "email-123" }, error: null });
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("invitation email service", () => {
  it("reports not configured when no Resend API key is set", async () => {
    vi.stubEnv("RESEND_API_KEY", "");

    await expect(invitationEmailService.send(invitation)).resolves.toBe("not_configured");
    expect(mocks.resendConstructor).not.toHaveBeenCalled();
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it("sends the existing invitation content using the configured Resend client", async () => {
    await expect(invitationEmailService.send(invitation)).resolves.toBe("sent");

    expect(mocks.resendConstructor).toHaveBeenCalledWith("re_test_secret");
    expect(mocks.send).toHaveBeenCalledWith({
      from: "WorkSphere <invites@example.com>",
      to: "member@example.com",
      subject: "Invitation to join <Design & Co>",
      text: "You have been invited to join <Design & Co> as TEAM_MEMBER. Accept the invitation: https://worksphere.example/accept-invitation?token=token%26value%3D1",
      html: "<p>You have been invited to join <strong>&lt;Design &amp; Co&gt;</strong> as TEAM_MEMBER.</p><p><a href=\"https://worksphere.example/accept-invitation?token=token%26value%3D1\">Accept invitation</a></p>"
    }, { idempotencyKey: expect.stringMatching(/^invitation\/[a-f0-9]{64}$/), signal: expect.any(AbortSignal) });
  });

  it("retries a transient response with the same key and rotates the key for a new token", async () => {
    mocks.send.mockResolvedValueOnce({
      data: null,
      error: { name: "application_error", statusCode: 503 }
    });
    await expect(invitationEmailService.send(invitation)).resolves.toBe("sent");
    await expect(invitationEmailService.send({ ...invitation, token: "rotated-token" })).resolves.toBe("sent");
    const [, firstOptions] = mocks.send.mock.calls[0];
    const [, retryOptions] = mocks.send.mock.calls[1];
    const [, rotatedOptions] = mocks.send.mock.calls[2];
    expect(retryOptions.idempotencyKey).toBe(firstOptions.idempotencyKey);
    expect(rotatedOptions.idempotencyKey).not.toBe(firstOptions.idempotencyKey);
  });

  it("preserves safe Resend error details and redacts secrets from API rejections", async () => {
    mocks.send.mockResolvedValue({
      data: null,
      error: {
        name: "validation_error",
        message:
          "Rejected re_test_secret; invitation token&value=1; encoded token%26value%3D1; Authorization: Bearer auth-secret",
        statusCode: 422
      }
    });

    await expect(invitationEmailService.send(invitation)).rejects.toMatchObject({
      name: "ResendApiResponseError",
      resendErrorName: "validation_error",
      resendErrorMessage:
        "Rejected [REDACTED]; invitation [REDACTED]; encoded [REDACTED]; Authorization: [REDACTED]",
      statusCode: 422
    });
    expect(mocks.send).toHaveBeenCalledTimes(1);
  });

  it("throws a safe error when Resend does not return a confirmation id", async () => {
    mocks.send.mockResolvedValue({ data: {}, error: null });

    await expect(invitationEmailService.send(invitation)).rejects.toThrow(
      "Resend did not confirm invitation email delivery."
    );
  });

  it("sanitizes thrown SDK errors so their details cannot leak secrets to logs", async () => {
    mocks.send.mockRejectedValue(new Error("Request failed with re_test_secret"));

    await expect(invitationEmailService.send(invitation)).rejects.toThrow(
      "Resend invitation email request failed."
    );
  });
});
