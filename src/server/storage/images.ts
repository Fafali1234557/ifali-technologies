import "server-only";
import sharp from "sharp";

export const MAX_LOGO_BYTES = 2 * 1024 * 1024; // 2 MB
export const LOGO_MAX_DIMENSION = 512;

export type ImageCheckResult =
  | { ok: true; bytes: Uint8Array; contentType: "image/webp" }
  | { ok: false; reason: "empty" | "too_large" | "unsupported_type" | "invalid_image" };

/**
 * Identifies an image by its first bytes ("magic numbers"), not by the file name or
 * the type the browser claims, which are both easy to fake.
 * Only PNG, JPEG and WebP are accepted. SVG is refused: it can contain scripts.
 */
export function detectImageType(bytes: Uint8Array): "png" | "jpeg" | "webp" | null {
  const b = bytes;
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) {
    return "png";
  }
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpeg";
  if (
    b.length >= 12 &&
    b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && // RIFF
    b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50 // WEBP
  ) {
    return "webp";
  }
  return null;
}

/**
 * Checks and cleans an uploaded logo:
 * 1. size limit (2 MB) and real image type (PNG/JPEG/WebP only);
 * 2. decodes it with a pixel limit (protects against "decompression bomb" files);
 * 3. re-encodes it as a fresh WebP, at most 512×512. Re-encoding throws away anything
 *    hidden in the original file, including location data (EXIF) from phone photos.
 */
export async function processLogo(input: Uint8Array): Promise<ImageCheckResult> {
  if (input.byteLength === 0) return { ok: false, reason: "empty" };
  if (input.byteLength > MAX_LOGO_BYTES) return { ok: false, reason: "too_large" };
  if (!detectImageType(input)) return { ok: false, reason: "unsupported_type" };

  try {
    const output = await sharp(input, { limitInputPixels: 25_000_000, failOn: "error" })
      .rotate() // respect phone orientation, then drop the metadata
      .resize(LOGO_MAX_DIMENSION, LOGO_MAX_DIMENSION, { fit: "inside", withoutEnlargement: true })
      .webp({ quality: 90 })
      .toBuffer();
    return { ok: true, bytes: new Uint8Array(output), contentType: "image/webp" };
  } catch {
    return { ok: false, reason: "invalid_image" };
  }
}

export const LOGO_ERROR_MESSAGES: Record<Exclude<ImageCheckResult, { ok: true }>["reason"], string> = {
  empty: "Choose an image file to upload.",
  too_large: "The logo must be 2 MB or smaller.",
  unsupported_type: "Upload a PNG, JPEG or WebP image.",
  invalid_image: "This file couldn't be read as an image. Try saving it again as PNG.",
};
