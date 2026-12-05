"use client";

import { createAuthClient } from "better-auth/react";

/**
 * Browser-side helper for signing in and out. It calls our own /api/auth endpoints,
 * which apply rate limiting, origin checks and audit logging on the server.
 * It holds no secrets.
 */
export const authClient = createAuthClient();
