import { createHash } from "node:crypto";
import sharp from "sharp";

export function sha256(buf: Buffer | string): string {
  return createHash("sha256").update(buf).digest("hex");
}

/** Thumbnail preserving aspect ratio; tall pages are cropped to the top section for previews. */
export async function makeThumbnail(png: Buffer, width = 360, maxHeight = 720): Promise<Buffer> {
  const meta = await sharp(png).metadata();
  const w = meta.width ?? width;
  const h = meta.height ?? width;
  const scale = width / w;
  const cropH = Math.min(h, Math.ceil(maxHeight / scale));
  return sharp(png)
    .extract({ left: 0, top: 0, width: w, height: cropH })
    .resize({ width, withoutEnlargement: true })
    .png({ compressionLevel: 8 })
    .toBuffer();
}
