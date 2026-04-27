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
}

export async function extractLastFrameAsDataUrl(
  videoUrl: string,
  opts: ExtractLastFrameOptions = {},
): Promise<string> {
  const quality = opts.quality ?? 0.9;
  const maxDimension = opts.maxDimension ?? 1024;
  const endOffset = opts.endOffsetSeconds ?? 0.05;

  const video = document.createElement('video');
  // crossOrigin must be set BEFORE assigning src so the request goes out
  // with the right CORS mode. anonymous = no cookies, just CORS headers.
  video.crossOrigin = 'anonymous';
  video.preload = 'auto';
  video.muted = true; // some browsers refuse to seek non-muted videos in bg
  video.playsInline = true;
  video.src = videoUrl;

  try {
    await waitForLoadedMetadata(video);
    // Some browsers report duration === Infinity for streamed sources until
    // the buffer is populated; force a play-pause to materialise it.
    if (!Number.isFinite(video.duration) || video.duration <= 0) {
      throw new Error('Durée vidéo introuvable.');
    }

    const seekTo = Math.max(0, video.duration - endOffset);
    await seekVideo(video, seekTo);

    const sourceW = video.videoWidth;
    const sourceH = video.videoHeight;
    if (!sourceW || !sourceH) {
      throw new Error('Dimensions vidéo introuvables.');
    }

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

    try {
      return canvas.toDataURL('image/jpeg', quality);
    } catch (err) {
      // SecurityError = canvas tainted by a non-CORS video. The user URL
      // doesn't permit cross-origin reads.
      throw new Error(
        `Lecture interdite par CORS sur cette vidéo. ${
          err instanceof Error ? err.message : ''
        }`.trim(),
      );
    }
  } finally {
    video.removeAttribute('src');
    video.load();
  }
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
