import { getSessionCookie } from "better-auth/cookies";
import { NextResponse, type NextRequest } from "next/server";

/**
 * Fast redirect: if there is no session cookie at all, send the visitor to sign-in
 * before rendering anything.
 *
 * THIS IS NOT A SECURITY CHECK. It only looks for a cookie; it does not check that
 * the session is valid. Every protected page and action checks the session and
 * permissions again on the server (requireTenantContext + requirePermission).
 */
export function proxy(request: NextRequest) {
  if (!getSessionCookie(request)) {
    const url = new URL("/sign-in", request.url);
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  // Everything except the public pages (sign-in, invitations, password reset), the auth
  // API, Next.js internals and static files.
  matcher: ["/((?!sign-in|accept-invite|forgot-password|reset-password|api/auth|_next/static|_next/image|favicon.ico|.*\\.[a-z0-9]+$).*)"],
};
