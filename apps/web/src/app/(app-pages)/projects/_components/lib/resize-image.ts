'use client';

/**
 * Client-side image resizer.
 *
 * Reference photos uploaded by the user are typically 3-10 MB phone shots.
 * Sending them raw to a server action blows the 1 MB body limit (Next.js
 * default). Reducing them to ~1024px on the longest side gives plenty of
 * resolution for Nano Banana / Kling identity matching and brings the
 * payload back under 500 KB in JPEG.
 *
 * Pure browser API (Canvas) — no deps, runs entirely in the user's tab.
 *
 * Returns a data URL (`data:image/...;base64,...`) ready to send to the
 * server. Keeps PNG when the source is PNG (preserves alpha if any), else
 * downscales to JPEG with quality 0.85 — the sweet spot for face/place refs.
 */
export interface ResizeOptions {
  /** Max dimension on the longest side. Defaults to 1024. */
  maxDimension?: number;
  /** JPEG quality when re-encoding (0-1). Defaults to 0.85. */
  quality?: number;
  /** Force a specific output mime. Defaults to file.type, falling back to JPEG. */
  outputMime?: 'image/jpeg' | 'image/png' | 'image/webp';
}

export async function resizeImageToDataUrl(
  file: File,
  opts: ResizeOptions = {},
): Promise<string> {
  const maxDimension = opts.maxDimension ?? 1024;
  const quality = opts.quality ?? 0.85;

  // Decide the output mime once, before reading. PNG sources keep alpha;
  // everything else gets re-encoded as JPEG to maximize compression.
  const sourceMime = file.type || 'image/jpeg';
  const outputMime: 'image/jpeg' | 'image/png' | 'image/webp' =
    opts.outputMime ??
    (sourceMime === 'image/png' || sourceMime === 'image/webp'
      ? (sourceMime as 'image/png' | 'image/webp')
      : 'image/jpeg');

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImage(objectUrl);
    const longest = Math.max(img.naturalWidth, img.naturalHeight);
    const scale = longest > maxDimension ? maxDimension / longest : 1;

    // No-op: small enough already and no re-encode requested.
    if (scale === 1 && outputMime === sourceMime) {
      return await fileToDataUrl(file);
    }

    const width = Math.round(img.naturalWidth * scale);
    const height = Math.round(img.naturalHeight * scale);

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      // Browser doesn't support Canvas 2D — extremely rare. Fallback to raw.
      return await fileToDataUrl(file);
    }
    ctx.drawImage(img, 0, 0, width, height);

    // toDataURL ignores the quality arg for PNG, which is what we want
    // (lossless). For JPEG/WebP it's used.
    return canvas.toDataURL(outputMime, quality);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Image load failed'));
    img.src = url;
  });
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}
