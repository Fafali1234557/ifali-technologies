import { toNextJsHandler } from "better-auth/next-js";
import { auth } from "@/server/auth/auth";

// Better Auth's HTTP endpoints (sign-in, sign-out, get-session...) under /api/auth/*.
export const { GET, POST } = toNextJsHandler(auth);
