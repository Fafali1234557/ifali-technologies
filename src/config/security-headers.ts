/**
 * HTTP security headers sent with every response (wired up in next.config.ts).
 *
 * Content-Security-Policy (CSP) tells the browser which sources a page may load code, styles,
 * images and connections from. Ours allows only this site itself, so a script or tracker injected
 * from another site cannot load, and the app cannot be shown inside another site's frame
 * (protects against "clickjacking").
 *
 * Known limit: Next.js puts small inline scripts in each page, so scripts also allow
 * 'unsafe-inline'. The stricter per-request "nonce" version would stop pages from being
 * pre-rendered; we can revisit it later. React escaping remains the main defence against
 * injected scripts (see docs/00-audit-and-architecture-proposal.md, section 7).
 */
export function contentSecurityPolicy(isDev: boolean): string {
  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    // 'unsafe-eval' is only needed by React's development tools, never in production.
    "script-src": ["'self'", "'unsafe-inline'", ...(isDev ? ["'unsafe-eval'"] : [])],
    // React writes style="" attributes (brand colours), which need 'unsafe-inline'.
    "style-src": ["'self'", "'unsafe-inline'"],
    "img-src": ["'self'", "data:", "blob:"],
    "font-src": ["'self'"],
    // The development server's live reload uses a WebSocket.
    "connect-src": ["'self'", ...(isDev ? ["ws:"] : [])],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'"],
    "frame-ancestors": ["'none'"],
    "frame-src": ["'none'"],
    "worker-src": ["'self'", "blob:"],
    "manifest-src": ["'self'"],
  };
  const parts = Object.entries(directives).map(([name, values]) => `${name} ${values.join(" ")}`);
  if (!isDev) parts.push("upgrade-insecure-requests");
  return parts.join("; ");
}

export function securityHeaders(isDev: boolean): { key: string; value: string }[] {
  const headers = [
    { key: "Content-Security-Policy", value: contentSecurityPolicy(isDev) },
    // Don't let the browser guess file types (an uploaded file can't be run as a script).
    { key: "X-Content-Type-Options", value: "nosniff" },
    // Older browsers that don't understand frame-ancestors.
    { key: "X-Frame-Options", value: "DENY" },
    // Other sites only learn our address, never the full page (invite and reset links carry tokens).
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    // We don't use the camera, microphone, location or browser payments.
    { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()" },
    // Pages opened from another site can't reach back into ours.
    { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  ];
  if (!isDev) {
    // Always use HTTPS for two years once a browser has seen the site over HTTPS.
    headers.push({ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" });
  }
  return headers;
}
