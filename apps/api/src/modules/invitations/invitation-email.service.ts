import { Resend } from "resend";

type InvitationEmailInput = {
  email: string;
  organizationName: string;
  role: string;
  token: string;
};

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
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

    let response;
    try {
      const resend = new Resend(apiKey);
      response = await resend.emails.send({
        from: process.env.EMAIL_FROM ?? "WorkSphere <no-reply@worksphere.local>",
        to: input.email,
        subject: `Invitation to join ${input.organizationName}`,
        text: `You have been invited to join ${input.organizationName} as ${input.role}. Accept the invitation: ${invitationUrl}`,
        html: `<p>You have been invited to join <strong>${organizationName}</strong> as ${role}.</p><p><a href="${safeInvitationUrl}">Accept invitation</a></p>`
      });
    } catch {
      throw new Error("Resend invitation email request failed.");
    }

    if (response.error) {
      throw new Error("Resend rejected the invitation email request.");
    }
    if (!response.data?.id) {
      throw new Error("Resend did not confirm invitation email delivery.");
    }

    return "sent";
  }
};
