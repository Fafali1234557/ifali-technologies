import "server-only";
import type { EmailMessage } from "./email";

/**
 * Email texts. Every value from the database is HTML-escaped, so a school or person
 * named `<script>` cannot inject anything into the email.
 */
export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function layout(title: string, bodyHtml: string): string {
  return `<!doctype html>
<html lang="en"><body style="margin:0;background:#f6f8fb;font-family:Arial,Helvetica,sans-serif;color:#0f172a">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px">
<tr><td style="padding:28px 28px 8px"><p style="margin:0;font-weight:bold;color:#1f6bff">IFALI SMS</p>
<h1 style="font-size:20px;margin:12px 0 0">${escapeHtml(title)}</h1></td></tr>
<tr><td style="padding:8px 28px 28px;font-size:15px;line-height:1.6">${bodyHtml}</td></tr>
</table>
<p style="font-size:12px;color:#64748b;margin:16px 0 0">Sent by IFALI SMS on behalf of your school. If you were not expecting this email, you can ignore it.</p>
</td></tr></table></body></html>`;
}

function button(url: string, label: string): string {
  return `<p style="margin:24px 0"><a href="${escapeHtml(url)}" style="display:inline-block;background:#1f6bff;color:#ffffff;text-decoration:none;font-weight:bold;padding:12px 20px;border-radius:8px">${escapeHtml(label)}</a></p>
<p style="font-size:13px;color:#475569">Or copy this link into your browser:<br><span style="word-break:break-all">${escapeHtml(url)}</span></p>`;
}

export function invitationEmail(input: {
  to: string;
  schoolName: string;
  roleLabel: string;
  inviterName: string;
  url: string;
  expiresInDays: number;
}): EmailMessage {
  const subject = `You're invited to ${input.schoolName} on IFALI SMS`;
  const intro = `${input.inviterName} has invited you to join ${input.schoolName} as ${input.roleLabel}.`;
  const expiry = `This invitation expires in ${input.expiresInDays} days and can only be used once.`;
  return {
    to: input.to,
    subject,
    html: layout(
      `Join ${input.schoolName}`,
      `<p>${escapeHtml(intro)}</p>${button(input.url, "Accept invitation")}<p style="font-size:13px;color:#475569">${escapeHtml(expiry)}</p>`,
    ),
    text: `${intro}\n\nAccept the invitation:\n${input.url}\n\n${expiry}`,
  };
}

export function passwordResetEmail(input: { to: string; name: string; url: string }): EmailMessage {
  const intro = `Hello ${input.name}, we received a request to reset your IFALI SMS password.`;
  const note = "This link expires in 1 hour. If you did not ask for this, ignore this email: your password stays the same.";
  return {
    to: input.to,
    subject: "Reset your IFALI SMS password",
    html: layout("Reset your password", `<p>${escapeHtml(intro)}</p>${button(input.url, "Choose a new password")}<p style="font-size:13px;color:#475569">${escapeHtml(note)}</p>`),
    text: `${intro}\n\nChoose a new password:\n${input.url}\n\n${note}`,
  };
}
