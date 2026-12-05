import "server-only";
import { getServerEnv } from "@/lib/env";

/**
 * Sending email (invitations, password resets).
 *
 * The app only talks to this small interface, so the provider can change without
 * touching feature code (see docs/adr/0005-email.md):
 * - RESEND_API_KEY set     -> ResendEmailSender (real email, through resend.com)
 * - development / test     -> ConsoleEmailSender (printed to the terminal; nothing is sent)
 * - production without key -> refuses, so invitations are never silently lost
 */
export type EmailMessage = {
  to: string;
  subject: string;
  html: string;
  text: string;
};

export interface EmailSender {
  send(message: EmailMessage): Promise<void>;
}

export class EmailNotConfiguredError extends Error {
  constructor() {
    super("Email sending is not configured. Set RESEND_API_KEY and EMAIL_FROM (see .env.example).");
    this.name = "EmailNotConfiguredError";
  }
}

/** Development and tests: prints the email instead of sending it. Tests can read `outbox`. */
export class ConsoleEmailSender implements EmailSender {
  readonly outbox: EmailMessage[] = [];

  async send(message: EmailMessage): Promise<void> {
    this.outbox.push(message);
    if (process.env.NODE_ENV === "test") return;
    console.info(
      `\n──── EMAIL (development: not really sent) ────\nTo: ${message.to}\nSubject: ${message.subject}\n\n${message.text}\n─────────────────────────────────────────────\n`,
    );
  }
}

/** Real email through Resend's HTTPS API (https://resend.com/docs/api-reference/emails/send-email). */
export class ResendEmailSender implements EmailSender {
  constructor(
    private readonly apiKey: string,
    private readonly from: string,
  ) {}

  async send(message: EmailMessage): Promise<void> {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${this.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: this.from,
        to: [message.to],
        subject: message.subject,
        html: message.html,
        text: message.text,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      // The status is enough to investigate; the response body may echo addresses, so it is not logged.
      throw new Error(`Resend refused the email (HTTP ${response.status})`);
    }
  }
}

let instance: EmailSender | undefined;

export function getEmailSender(): EmailSender {
  if (instance) return instance;
  const env = getServerEnv();
  if (env.RESEND_API_KEY) {
    if (!env.EMAIL_FROM) throw new EmailNotConfiguredError();
    instance = new ResendEmailSender(env.RESEND_API_KEY, env.EMAIL_FROM);
  } else if (env.NODE_ENV === "production") {
    throw new EmailNotConfiguredError();
  } else {
    instance = new ConsoleEmailSender();
  }
  return instance;
}

/** Tests only: replace the sender (e.g. with one that fails). */
export function setEmailSenderForTests(sender: EmailSender | undefined): void {
  if (process.env.NODE_ENV !== "test") throw new Error("setEmailSenderForTests is for tests only");
  instance = sender;
}
