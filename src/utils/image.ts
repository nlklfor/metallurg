/** Longest side, px, of a photo after shrinkImage. */
export const SHRINK_MAX_SIDE = 1600;

/** Scaled size that fits `max` on the longest side (never upscales). */
export function fitWithin(width: number, height: number, max = SHRINK_MAX_SIDE) {
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

/**
 * Re-encode a photo as a JPEG of at most SHRINK_MAX_SIDE px, so a 12 MP phone
 * shot uploads as a few hundred KB. Also drops EXIF (location) data. Throws if
 * the browser can't decode the file (e.g. HEIC outside Safari).
 */
export async function shrinkImage(file: Blob, quality = 0.85): Promise<Blob> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  try {
    const { width, height } = fitWithin(bitmap.width, bitmap.height);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("NO_CANVAS");
    ctx.fillStyle = "#fff"; // transparent PNGs → white, not black
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(bitmap, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", quality)
    );
    if (!blob) throw new Error("ENCODE_FAILED");
    return blob;
  } finally {
    bitmap.close();
  }
}
