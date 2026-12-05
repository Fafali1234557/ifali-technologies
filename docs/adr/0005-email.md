# 0005: Email (invitations and password resets)

**Status:** Accepted (5 December 2026). Provider: **Resend**, chosen by the founder.

## Decision
- All email goes through one small interface, `EmailSender` (`src/server/email/email.ts`).
  - `RESEND_API_KEY` set: real email through Resend's HTTPS API (no extra npm package).
  - Development and tests, no key: emails are printed to the terminal running `npm run dev`
    (tests keep them in memory and never send real email, even if `.env` has a key).
  - Production without a key: the app refuses to send, with a clear message, so invitations
    are never silently lost.
- Email texts (`src/server/email/templates.ts`) escape every value from the database.
- **Invitations:** a random 256-bit secret in the link; only its SHA-256 hash is stored.
  A link is valid once, for 7 days, for one email, one school and one role. Re-sending
  replaces the secret, so older emails stop working. At most 50 invitations per school per
  hour, and 5 sends per invitation.
- **Password reset:** Better Auth's built-in flow. Links last 1 hour and work once. A reset
  signs the person out on every device. The answer is the same whether or not an email has
  an account, so the page cannot be used to discover who is registered.
- If sending fails, the invitation is kept, the admin is told, and the failure is audited.

## Why
One interface keeps the provider swappable. Storing only token hashes means a copy of the
database cannot be used to take over invitations.

## Setting up Resend (founder)
1. Create an account at https://resend.com.
2. Add and verify your sending domain (Resend shows DNS records to add at your domain host).
3. Create an API key with "Sending access" only.
4. In `.env` set `RESEND_API_KEY=re_...` and `EMAIL_FROM="IFALI SMS <no-reply@your-domain>"`.
5. Restart `npm run dev`. Never commit `.env` or paste the key anywhere else.
