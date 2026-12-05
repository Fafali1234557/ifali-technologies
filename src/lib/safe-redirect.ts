/**
 * Where to go after signing in. Only addresses inside this app are allowed, so a
 * crafted link like /sign-in?next=https://evil.example cannot send people elsewhere.
 */
export function safeNextPath(next: unknown, fallback = "/dashboard"): string {
  if (typeof next !== "string") return fallback;
  if (!next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return fallback;
  if (/\s/.test(next) || next.includes("\\") || next.length > 500) return fallback;
  return next;
}
