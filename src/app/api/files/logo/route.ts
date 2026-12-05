import { getTenantResolution } from "@/server/tenant/context";
import { getStorage } from "@/server/storage/storage";

/**
 * Serves the CURRENT school's logo to signed-in members of that school.
 *
 * The school comes from the session, never from the URL, so nobody can fetch
 * another school's logo by guessing a link. The `?v=` query parameter the app adds
 * is only there to refresh browser caches after a logo changes; it is ignored here.
 */
export async function GET(): Promise<Response> {
  const resolution = await getTenantResolution();
  if (!resolution) return new Response(null, { status: 401 });
  if (resolution.kind !== "ok") return new Response(null, { status: 403 });

  const key = resolution.context.school.logoFileKey;
  if (!key) return new Response(null, { status: 404 });

  const bytes = await getStorage().get(key);
  if (!bytes) return new Response(null, { status: 404 });

  return new Response(Buffer.from(bytes), {
    status: 200,
    headers: {
      // Logos are always re-encoded to WebP on upload (see src/server/storage/images.ts).
      "Content-Type": "image/webp",
      "Content-Length": String(bytes.byteLength),
      // Only this browser may cache it; shared caches (proxies) must not.
      "Cache-Control": "private, max-age=86400",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });
}
