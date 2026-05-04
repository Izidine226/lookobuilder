'use client';

/**
 * Client-side last-frame extractor.
 *
 * Use case: when scene N's video is ready, the user can grab its very last
 * still and reuse it as the start frame of scene N+1. That guarantees
 * visual continuity between successive Kling clips without re-generating
 * the keyframe from scratch.
 *
 * Implementation: a hidden <video> element seeks to (duration − ε), pauses,
 * and the current frame is rasterised onto a <canvas>. We then export the
 * canvas as a JPEG data URL ready for `importSceneImageAction`.
 *
 * Browser-only. No ffmpeg, no server round-trip. The catch is CORS — the
 * source URL must allow cross-origin reads, otherwise canvas.toDataURL()
 * throws SecurityError on a tainted canvas. Kling's CDN serves
 * Access-Control-Allow-Origin: * so this works in practice; if a future
 * provider doesn't, we'd need a server proxy.
 */

export interface ExtractLastFrameOptions {
  /** Output JPEG quality (0-1). Defaults to 0.9 — slightly higher than the
   *  upload resizer because the source is already compressed video. */
  quality?: number;
  /** Cap the longest side. Defaults to 1024 to match resize-image.ts. */
  maxDimension?: number;
  /** Seconds before `duration` to seek to. Some encoders cut a few frames
   *  short of the reported duration — pulling back a fraction guarantees a
   *  decoded frame. Defaults to 0.05s. */
  endOffsetSeconds?: number;
  /** Treat the video as if it ended at this timestamp (in seconds). Used
   *  when the user has set a trim end in the editor — we extract the last
   *  KEPT frame, not the last frame of the underlying file. */
  effectiveEndSeconds?: number;
}

export async function extractLastFrameAsDataUrl(
  videoUrl: string,
  opts: ExtractLastFrameOptions = {},
): Promise<string> {
  const quality = opts.quality ?? 0.9;
  const maxDimension = opts.maxDimension ?? 1024;
  const endOffset = opts.endOffsetSeconds ?? 0.05;

  // Pre-fetch the file into memory as a blob URL. Two reasons:
  //   1. Kling's CDN may not advertise byte-range support, in which case
  //      the browser can't seek past the buffered tail and the auto-extract
  //      ends up scrubbing nothing (= black canvas).
  //   2. A blob URL is local — seeks are instant + fully decoded.
  // Without this step, large remote videos randomly hang on `currentTime =`.
  const blobUrl = await fetchAsBlobUrl(videoUrl);

  const video = document.createElement('video');
  // Attach offscreen so the compositor actually paints frames — detached
  // <video> elements skip rVFC on some browsers and waitForFrameReady hangs.
  video.style.position = 'fixed';
  video.style.left = '-10000px';
  video.style.top = '0';
  video.style.width = '2px';
  video.style.height = '2px';
  video.preload = 'auto';
  video.muted = true; // some browsers refuse to seek non-muted videos in bg
  video.playsInline = true;
  video.src = blobUrl;
  document.body.appendChild(video);

  try {
    await waitForLoadedMetadata(video);
    // Some browsers report duration === Infinity for streamed sources until
    // the buffer is populated; force a play-pause to materialise it.
    if (!Number.isFinite(video.duration) || video.duration <= 0) {
      throw new Error('Durée vidéo introuvable.');
    }

    // Walk backward from the end until we find a non-black frame. Some
    // encoders pad the tail with empty frames or fail to decode the very
    // last sample within the seek-precision window — taking the first
    // non-black frame from a small ladder is more reliable than trusting
    // a single offset.
    //
    // When the caller passes `effectiveEndSeconds` (user-set trim point),
    // we walk back from THAT instead of the file's duration so we extract
    // the last frame of the KEPT window.
    const cap =
      typeof opts.effectiveEndSeconds === 'number' &&
      opts.effectiveEndSeconds > 0
        ? Math.min(opts.effectiveEndSeconds, video.duration)
        : video.duration;
    const offsets = [endOffset, 0.2, 0.5, 1.0, 1.5];
    for (let i = 0; i < offsets.length; i++) {
      const o = offsets[i];
      const seekTo = Math.max(0, cap - o);
      await seekVideo(video, seekTo);
      await waitForFrameReady(video);
      const canvas = drawVideoToCanvas(video, { maxDimension });
      if (!isCanvasMostlyBlack(canvas)) {
        return canvasToDataUrl(canvas, quality);
      }
    }
    // All retries returned black — surface a clear error so the UI can
    // route the user to the manual picker instead of importing a void frame.
    throw new Error(
      'Impossible d\'extraire une frame visible (toutes les tentatives sont noires). Utilise « Choisir une frame » pour sélectionner manuellement.',
    );
  } finally {
    video.removeAttribute('src');
    video.load();
    if (video.parentNode) video.parentNode.removeChild(video);
    URL.revokeObjectURL(blobUrl);
  }
}

/**
 * Fetch a remote video URL and return a local blob URL. Used so that any
 * subsequent seeks happen against fully-decoded local data — sidesteps
 * brittle byte-range support on remote CDNs and lets <video> scrub freely.
 *
 * Caller is responsible for `URL.revokeObjectURL` once done.
 */
export async function fetchAsBlobUrl(url: string): Promise<string> {
  const res = await fetch(url, { credentials: 'omit' });
  if (!res.ok) {
    throw new Error(`Échec du téléchargement de la vidéo (HTTP ${res.status}).`);
  }
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}

/**
 * Rasterise the current frame of a loaded HTMLVideoElement to a JPEG data URL.
 * Used both by `extractLastFrameAsDataUrl` (auto-extract) and the frame
 * picker dialog (manual scrub). The frame picker is responsible for
 * settling the video to the desired time before calling this — the
 * native <video controls> + user click already gives us a stable frame.
 */
export function captureFrameFromVideoElement(
  video: HTMLVideoElement,
  opts: { quality?: number; maxDimension?: number } = {},
): string {
  const canvas = drawVideoToCanvas(video, opts);
  return canvasToDataUrl(canvas, opts.quality ?? 0.9);
}

function drawVideoToCanvas(
  video: HTMLVideoElement,
  opts: { maxDimension?: number } = {},
): HTMLCanvasElement {
  const sourceW = video.videoWidth;
  const sourceH = video.videoHeight;
  if (!sourceW || !sourceH) {
    throw new Error('Dimensions vidéo introuvables.');
  }
  const maxDimension = opts.maxDimension ?? 1024;
  const longest = Math.max(sourceW, sourceH);
  const scale = longest > maxDimension ? maxDimension / longest : 1;
  const width = Math.round(sourceW * scale);
  const height = Math.round(sourceH * scale);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D indisponible.');
  ctx.drawImage(video, 0, 0, width, height);
  return canvas;
}

function canvasToDataUrl(canvas: HTMLCanvasElement, quality: number): string {
  try {
    return canvas.toDataURL('image/jpeg', quality);
  } catch (err) {
    // SecurityError = canvas tainted by a non-CORS video.
    throw new Error(
      `Lecture interdite par CORS sur cette vidéo. ${
        err instanceof Error ? err.message : ''
      }`.trim(),
    );
  }
}

/**
 * Heuristic: returns true when nearly every sampled pixel is near-black.
 * We sample a 12×12 grid (144 points) which is way cheaper than reading
 * the full pixel buffer and good enough to distinguish "truly empty
 * frame" from "dark scene with detail".
 */
function isCanvasMostlyBlack(canvas: HTMLCanvasElement): boolean {
  const ctx = canvas.getContext('2d');
  if (!ctx) return false;
  const w = canvas.width;
  const h = canvas.height;
  if (!w || !h) return true;
  const samplesPerSide = 12;
  const blackThreshold = 16; // RGB channel value 0-255
  let blackCount = 0;
  let total = 0;
  for (let i = 1; i <= samplesPerSide; i++) {
    for (let j = 1; j <= samplesPerSide; j++) {
      const x = Math.floor((w * i) / (samplesPerSide + 1));
      const y = Math.floor((h * j) / (samplesPerSide + 1));
      const [r, g, b] = ctx.getImageData(x, y, 1, 1).data;
      total += 1;
      if (r < blackThreshold && g < blackThreshold && b < blackThreshold) {
        blackCount += 1;
      }
    }
  }
  return blackCount / total > 0.95;
}

/**
 * Wait until the video has actually rendered the seeked frame to the
 * compositor. `seeked` fires when seeking finishes but the GPU may not
 * have painted the new frame yet, which is why naive captures come back
 * black. requestVideoFrameCallback is the right hook on Chromium/Safari;
 * everywhere else we fall back to two RAFs (one to flush, one to paint).
 */
function waitForFrameReady(video: HTMLVideoElement): Promise<void> {
  return new Promise((resolve) => {
    // biome-ignore lint/suspicious/noExplicitAny: rVFC not in lib.dom yet
    const v = video as any;
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    if (typeof v.requestVideoFrameCallback === 'function') {
      v.requestVideoFrameCallback(() => done());
    } else {
      requestAnimationFrame(() => requestAnimationFrame(() => done()));
    }
    // Safety net: rVFC may never fire on detached / hidden videos despite
    // the offscreen attachment. After 500ms, give up waiting and let the
    // capture run anyway — the black-frame detector will retry if needed.
    setTimeout(done, 500);
  });
}

function waitForLoadedMetadata(video: HTMLVideoElement): Promise<void> {
  return new Promise((resolve, reject) => {
    const onLoaded = () => {
      cleanup();
      resolve();
    };
    const onError = () => {
      cleanup();
      reject(new Error('Échec du chargement de la vidéo.'));
    };
    const cleanup = () => {
      video.removeEventListener('loadedmetadata', onLoaded);
      video.removeEventListener('error', onError);
    };
    if (video.readyState >= 1) {
      resolve();
      return;
    }
    video.addEventListener('loadedmetadata', onLoaded);
    video.addEventListener('error', onError);
  });
}

function seekVideo(video: HTMLVideoElement, time: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const onSeeked = () => {
      cleanup();
      resolve();
    };
    const onError = () => {
      cleanup();
      reject(new Error('Échec du seek vidéo.'));
    };
    const cleanup = () => {
      video.removeEventListener('seeked', onSeeked);
      video.removeEventListener('error', onError);
    };
    video.addEventListener('seeked', onSeeked);
    video.addEventListener('error', onError);
    video.currentTime = time;
  });
}
