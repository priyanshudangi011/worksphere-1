import nodemailer, { type Transporter } from "nodemailer";

type InvitationEmailInput = {
  email: string;
  organizationName: string;
  role: string;
  token: string;
};

let transporter: Transporter | undefined;
let configuredSmtpUrl: string | undefined;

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
    const smtpUrl = process.env.SMTP_URL;
    if (!smtpUrl) {
      return "not_configured";
    }

    if (!transporter || configuredSmtpUrl !== smtpUrl) {
      transporter = nodemailer.createTransport(smtpUrl);
      configuredSmtpUrl = smtpUrl;
    }

    const invitationUrl = new URL("/accept-invitation", process.env.WEB_ORIGIN ?? "http://localhost:3000");
    invitationUrl.searchParams.set("token", input.token);
    const organizationName = escapeHtml(input.organizationName);
    const role = escapeHtml(input.role);
    const safeInvitationUrl = escapeHtml(invitationUrl.toString());

    await transporter.sendMail({
      from: process.env.EMAIL_FROM ?? "WorkSphere <no-reply@worksphere.local>",
      to: input.email,
      subject: `Invitation to join ${input.organizationName}`,
      text: `You have been invited to join ${input.organizationName} as ${input.role}. Accept the invitation: ${invitationUrl}`,
      html: `<p>You have been invited to join <strong>${organizationName}</strong> as ${role}.</p><p><a href="${safeInvitationUrl}">Accept invitation</a></p>`
    });
    return "sent";
  }
};
