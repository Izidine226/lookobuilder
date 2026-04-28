'use client';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Spinner } from '@/components/ui/spinner';
import { cn } from '@/lib/utils';
import { Camera, ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  captureFrameFromVideoElement,
  fetchAsBlobUrl,
} from './lib/extract-last-frame';

interface FramePickerDialogProps {
  /** URL of the video to scrub through. Falsy → dialog renders nothing. */
  videoUrl: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Called once the user picks a frame. Receives a JPEG data URL ready
   *  for `importSceneImageAction`. The dialog auto-closes on success. */
  onPick: (dataUrl: string) => void | Promise<void>;
}

/**
 * Modal that loads a previously-generated scene video and lets the user
 * scrub to any timestamp before capturing that frame as the start image
 * of the current scene. Native <video controls> handles seek + play, and
 * we read the rasterised frame from the same element when the user clicks
 * "Capturer cette frame".
 *
 * Why client-side: we already extract the last frame this way; the
 * picker is just the same primitive with a draggable timestamp. No
 * server round-trip, no ffmpeg dependency.
 */
// Default Kling output is 24 fps. Without a real frame-rate API on
// HTMLVideoElement we just step by the same constant — matches the cinematic
// cadence the rest of the pipeline assumes.
const FPS = 24;
const FRAME_STEP = 1 / FPS;

/** Render seconds as `M:SS:FF` (frame-aware timecode), à la NLE software. */
function formatTimecode(seconds: number, fps: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) seconds = 0;
  const totalFrames = Math.round(seconds * fps);
  const m = Math.floor(totalFrames / (fps * 60));
  const s = Math.floor(totalFrames / fps) % 60;
  const f = totalFrames % fps;
  return `${m}:${s.toString().padStart(2, '0')}:${f.toString().padStart(2, '0')}`;
}

export function FramePickerDialog({
  videoUrl,
  open,
  onOpenChange,
  onPick,
}: FramePickerDialogProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [isCapturing, setIsCapturing] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  // Fully-fetched blob URL — using it as the <video> src guarantees seeks
  // are instant + frame-precise. Without it, scrubbing forward only works
  // up to the latest buffered byte (Kling CDN may not advertise Ranges).
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Reset capture state whenever the dialog cycles open. Avoids a stale
  // spinner if the previous capture errored mid-flight.
  useEffect(() => {
    if (!open) {
      setIsCapturing(false);
      setIsPlaying(false);
    }
  }, [open]);

  // Pre-fetch the source URL as a blob each time the dialog opens with a
  // fresh URL. Cleanup revokes the object URL.
  useEffect(() => {
    if (!open || !videoUrl) {
      setBlobUrl(null);
      return;
    }
    let cancelled = false;
    setLoadError(null);
    setBlobUrl(null);
    fetchAsBlobUrl(videoUrl)
      .then((url) => {
        if (cancelled) {
          URL.revokeObjectURL(url);
          return;
        }
        setBlobUrl(url);
      })
      .catch((err) => {
        if (!cancelled) {
          setLoadError(
            err instanceof Error ? err.message : 'Téléchargement échoué.',
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, videoUrl]);

  // Revoke the previous blob URL when it's swapped out or the dialog closes.
  useEffect(() => {
    return () => {
      if (blobUrl) URL.revokeObjectURL(blobUrl);
    };
  }, [blobUrl]);

  // Wire video events → React state. The custom transport relies on these
  // (and only these) for its display. We depend on `blobUrl` so the effect
  // re-runs once the <video> element actually mounts (blobUrl null →
  // truthy = render); otherwise listeners attach to a not-yet-existing
  // element and we miss the first `durationchange`, leaving the slider
  // pinned at 0 / 0.
  useEffect(() => {
    if (!blobUrl) return;
    const v = videoRef.current;
    if (!v) return;
    const onTime = () => setCurrentTime(v.currentTime);
    const onDuration = () =>
      setDuration(Number.isFinite(v.duration) ? v.duration : 0);
    const onLoadedMetadata = () => {
      // Some browsers fire durationchange BEFORE we attach — read it back
      // explicitly on metadata-load to catch up.
      if (Number.isFinite(v.duration)) setDuration(v.duration);
    };
    const onPlay = () => setIsPlaying(true);
    const onPause = () => setIsPlaying(false);
    v.addEventListener('timeupdate', onTime);
    v.addEventListener('durationchange', onDuration);
    v.addEventListener('loadedmetadata', onLoadedMetadata);
    v.addEventListener('play', onPlay);
    v.addEventListener('pause', onPause);
    // Sync immediately in case the events already fired before we mounted.
    if (Number.isFinite(v.duration) && v.duration > 0) setDuration(v.duration);
    return () => {
      v.removeEventListener('timeupdate', onTime);
      v.removeEventListener('durationchange', onDuration);
      v.removeEventListener('loadedmetadata', onLoadedMetadata);
      v.removeEventListener('play', onPlay);
      v.removeEventListener('pause', onPause);
    };
  }, [blobUrl, open]);

  const seek = useCallback(
    (t: number) => {
      const v = videoRef.current;
      if (!v) return;
      // Frame-precise seeks while paused — matches editor expectations.
      if (!v.paused) v.pause();
      v.currentTime = Math.max(0, Math.min(duration || t, t));
    },
    [duration],
  );

  const togglePlay = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      void v.play();
    } else {
      v.pause();
    }
  };

  const capture = async () => {
    const video = videoRef.current;
    if (!video) return;
    if (Number.isNaN(video.currentTime)) {
      toast.error('Position vidéo invalide.');
      return;
    }
    setIsCapturing(true);
    try {
      // Pause first — drawing a paused frame is more deterministic than
      // racing against the playback compositor.
      if (!video.paused) video.pause();
      const dataUrl = captureFrameFromVideoElement(video);
      await onPick(dataUrl);
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Capture échouée.');
    } finally {
      setIsCapturing(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-2xl">
        <DialogHeader>
          <DialogTitle>Choisir une frame de la scène précédente</DialogTitle>
          <DialogDescription>
            Avance ou recule dans la vidéo, mets en pause sur le moment qui
            te convient, puis clique sur <strong>Capturer cette frame</strong>.
          </DialogDescription>
        </DialogHeader>

        {videoUrl ? (
          <div className="space-y-2">
            {/* Letterboxed viewer, à la Premiere/CapCut/Resolve. */}
            <div className="flex max-h-[55vh] min-h-[200px] items-center justify-center overflow-hidden rounded-md bg-black">
              {blobUrl ? (
                <video
                  ref={videoRef}
                  src={blobUrl}
                  playsInline
                  muted
                  preload="auto"
                  onClick={togglePlay}
                  className="max-h-[55vh] w-auto max-w-full cursor-pointer object-contain"
                />
              ) : loadError ? (
                <p className="px-4 text-center text-xs text-destructive">
                  {loadError}
                </p>
              ) : (
                <span className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Spinner className="size-3.5" /> Téléchargement de la vidéo…
                </span>
              )}
            </div>

            {/* Editor-style transport: play/pause, frame step, scrubber,
                time display. The scrubber is a styled <input type="range">
                so we get keyboard arrows + a11y for free; the step matches
                a single frame so ←/→ moves frame-by-frame too. */}
            <div className="rounded-md border bg-muted/10 px-3 py-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => seek(currentTime - FRAME_STEP)}
                  className="rounded p-1 hover:bg-background"
                  title="Frame précédente (←)"
                  disabled={isCapturing || !blobUrl}
                >
                  <ChevronLeft className="size-4" />
                </button>
                <button
                  type="button"
                  onClick={togglePlay}
                  className="rounded bg-primary p-1.5 text-primary-foreground hover:opacity-90"
                  title={isPlaying ? 'Pause (espace)' : 'Lecture (espace)'}
                  disabled={isCapturing || !blobUrl}
                >
                  {isPlaying ? (
                    <Pause className="size-4" />
                  ) : (
                    <Play className="size-4" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => seek(currentTime + FRAME_STEP)}
                  className="rounded p-1 hover:bg-background"
                  title="Frame suivante (→)"
                  disabled={isCapturing || !blobUrl}
                >
                  <ChevronRight className="size-4" />
                </button>
                <span className="ml-1 font-mono text-[11px] tabular-nums text-muted-foreground">
                  {formatTimecode(currentTime, FPS)}
                  <span className="mx-1 opacity-50">/</span>
                  {formatTimecode(duration, FPS)}
                </span>
              </div>

              <input
                type="range"
                min={0}
                max={duration || 0}
                step={FRAME_STEP}
                value={currentTime}
                onChange={(e) => seek(Number(e.target.value))}
                disabled={!duration || isCapturing}
                className={cn(
                  'mt-2 h-1.5 w-full cursor-pointer appearance-none rounded-full bg-muted',
                  'accent-primary',
                )}
                aria-label="Position dans la vidéo"
              />
            </div>
          </div>
        ) : (
          <p className="rounded-md border border-dashed bg-muted/10 px-3 py-4 text-center text-xs text-muted-foreground">
            Aucune vidéo précédente disponible.
          </p>
        )}

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={isCapturing || !blobUrl}
          >
            Annuler
          </Button>
          <Button
            type="button"
            onClick={capture}
            disabled={!videoUrl || isCapturing}
          >
            {isCapturing ? (
              <Spinner className="mr-1 size-3.5" />
            ) : (
              <Camera className="mr-1 size-3.5" />
            )}
            Capturer cette frame
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
