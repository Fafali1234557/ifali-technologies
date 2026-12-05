import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { LOGO_MAX_DIMENSION, MAX_LOGO_BYTES, detectImageType, processLogo } from "@/server/storage/images";

async function png(width: number, height: number) {
  return new Uint8Array(
    await sharp({ create: { width, height, channels: 3, background: { r: 30, g: 100, b: 255 } } }).png().toBuffer(),
  );
}

describe("detectImageType (by content, not by name)", () => {
  it("recognises PNG, JPEG and WebP", async () => {
    const base = sharp({ create: { width: 4, height: 4, channels: 3, background: "#ffffff" } });
    expect(detectImageType(new Uint8Array(await base.clone().png().toBuffer()))).toBe("png");
    expect(detectImageType(new Uint8Array(await base.clone().jpeg().toBuffer()))).toBe("jpeg");
    expect(detectImageType(new Uint8Array(await base.clone().webp().toBuffer()))).toBe("webp");
  });

  it("does not accept SVG, HTML or a renamed text file", () => {
    const enc = new TextEncoder();
    expect(detectImageType(enc.encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'))).toBeNull();
    expect(detectImageType(enc.encode("<html><body>hi</body></html>"))).toBeNull();
    expect(detectImageType(enc.encode("just some text pretending to be logo.png"))).toBeNull();
    expect(detectImageType(new Uint8Array())).toBeNull();
  });
});

describe("processLogo", () => {
  it("re-encodes a valid image to WebP", async () => {
    const result = await processLogo(await png(100, 60));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.contentType).toBe("image/webp");
      expect(detectImageType(result.bytes)).toBe("webp");
    }
  });

  it("shrinks large images to fit 512 x 512, keeping the shape", async () => {
    const result = await processLogo(await png(2000, 1000));
    expect(result.ok).toBe(true);
    if (result.ok) {
      const meta = await sharp(result.bytes).metadata();
      expect(meta.width).toBe(LOGO_MAX_DIMENSION);
      expect(meta.height).toBe(LOGO_MAX_DIMENSION / 2);
    }
  });

  it("does not enlarge small images", async () => {
    const result = await processLogo(await png(40, 40));
    if (!result.ok) throw new Error("expected ok");
    expect((await sharp(result.bytes).metadata()).width).toBe(40);
  });

  it("refuses empty, oversized, SVG and corrupt files", async () => {
    expect(await processLogo(new Uint8Array())).toEqual({ ok: false, reason: "empty" });

    const huge = new Uint8Array(MAX_LOGO_BYTES + 1);
    huge.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(await processLogo(huge)).toEqual({ ok: false, reason: "too_large" });

    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>');
    expect(await processLogo(svg)).toEqual({ ok: false, reason: "unsupported_type" });

    const corrupt = new Uint8Array(200);
    corrupt.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(await processLogo(corrupt)).toEqual({ ok: false, reason: "invalid_image" });
  });
});
