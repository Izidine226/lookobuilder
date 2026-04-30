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
import {
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  RotateCcw,
  Save,
  Scissors,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { fetchAsBlobUrl } from './lib/extract-last-frame';

interface VideoTrimDialogProps {
  /** Source URL — falsy ⇒ dialog renders nothing. */
  videoUrl: string | null;
  /** Currently-persisted trim window. Both null ⇒ no trim. */
  currentTrimStart: number | null;
  currentTrimEnd: number | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Called with the new bounds. Receiving null on either side means
   *  "no trim on that side" (full clip). */
  onSave: (
    startSeconds: number | null,
    endSeconds: number | null,
  ) => Promise<void>;
}

// Same FPS assumption as FramePickerDialog — kling-v3 outputs 24 fps.
const FPS = 24;
const FRAME_STEP = 1 / FPS;
// Hard floor between start and end so the kept window is never empty.
const MIN_GAP = 0.2;

function formatTimecode(seconds: number, fps: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) seconds = 0;
  const totalFrames = Math.round(seconds * fps);
  const m = Math.floor(totalFrames / (fps * 60));
  const s = Math.floor(totalFrames / fps) % 60;
  const f = totalFrames % fps;
  return `${m}:${s.toString().padStart(2, '0')}:${f.toString().padStart(2, '0')}`;
}

/**
 * Sibling of FramePickerDialog — same player + transport, but the user
 * marks IN/OUT points instead of capturing a single frame.
 *
 * Workflow :
 *   1. Scrub to the moment the kept window should START → click « Marquer
 *      le début ici ».
 *   2. Scrub to the moment the kept window should END → click « Marquer
 *      la fin ici ».
 *   3. The shaded band on the timeline shows the kept window.
 *   4. Press Enregistrer to persist.
 *
 * Design notes :
 *   - We fetch the source as a blob URL first (same trick as the picker)
 *     so seeks are instant + frame-precise.
 *   - "Marquer la fin ici" is the most common action for the user (the AI
 *     overshoots), so it's the primary CTA in the transport row.
 *   - Reset clears both bounds in one click.
 */
export function VideoTrimDialog({
  videoUrl,
  currentTrimStart,
  currentTrimEnd,
  open,
  onOpenChange,
  onSave,
}: VideoTrimDialogProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);

  // Working copy of the bounds — only persisted on Save.
  const [trimStart, setTrimStart] = useState<number | null>(null);
  const [trimEnd, setTrimEnd] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);

  // Reset working state every time the dialog opens.
  useEffect(() => {
    if (!open) return;
    setTrimStart(currentTrimStart ?? null);
    setTrimEnd(currentTrimEnd ?? null);
    setSaving(false);
    setIsPlaying(false);
    setCurrentTime(0);
  }, [open, currentTrimStart, currentTrimEnd]);

  // Pre-fetch as blob (frame-precise seeks).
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

  useEffect(() => {
    return () => {
      if (blobUrl) URL.revokeObjectURL(blobUrl);
    };
  }, [blobUrl]);

  // Wire video events → React state.
  useEffect(() => {
    if (!blobUrl) return;
    const v = videoRef.current;
    if (!v) return;
    const onTime = () => setCurrentTime(v.currentTime);
    const onDur = () =>
      setDuration(Number.isFinite(v.duration) ? v.duration : 0);
    const onPlay = () => setIsPlaying(true);
    const onPause = () => setIsPlaying(false);
    v.addEventListener('timeupdate', onTime);
    v.addEventListener('durationchange', onDur);
    v.addEventListener('loadedmetadata', onDur);
    v.addEventListener('play', onPlay);
    v.addEventListener('pause', onPause);
    if (Number.isFinite(v.duration) && v.duration > 0) setDuration(v.duration);
    return () => {
      v.removeEventListener('timeupdate', onTime);
      v.removeEventListener('durationchange', onDur);
      v.removeEventListener('loadedmetadata', onDur);
      v.removeEventListener('play', onPlay);
      v.removeEventListener('pause', onPause);
    };
  }, [blobUrl, open]);

  // Live clamp during playback so the user previews the cut.
  useEffect(() => {
    if (!blobUrl) return;
    const v = videoRef.current;
    if (!v) return;
    const onTimeUpdate = () => {
      const max = trimEnd ?? Number.POSITIVE_INFINITY;
      if (v.currentTime >= max) {
        v.pause();
        v.currentTime = max;
      }
      const min = trimStart ?? 0;
      if (v.currentTime < min - 0.05) {
        v.currentTime = min;
      }
    };
    v.addEventListener('timeupdate', onTimeUpdate);
    return () => v.removeEventListener('timeupdate', onTimeUpdate);
  }, [blobUrl, trimStart, trimEnd]);

  const seek = useCallback(
    (t: number) => {
      const v = videoRef.current;
      if (!v) return;
      if (!v.paused) v.pause();
      v.currentTime = Math.max(0, Math.min(duration || t, t));
    },
    [duration],
  );

  const togglePlay = () => {
    const v = videoRef.current;
    if (!v) return;
    // If paused at the trim end, resume from the trim start so Play feels
    // intuitive after the auto-stop.
    if (v.paused) {
      const max = trimEnd ?? duration;
      if (max > 0 && v.currentTime >= max - 0.02) {
        v.currentTime = trimStart ?? 0;
      }
      void v.play();
    } else {
      v.pause();
    }
  };

  const markIn = () => {
    // Don't let the new IN cross the existing OUT.
    const out = trimEnd ?? duration;
    const next = Math.min(currentTime, out - MIN_GAP);
    setTrimStart(Math.max(0, next));
  };
  const markOut = () => {
    const inP = trimStart ?? 0;
    const next = Math.max(currentTime, inP + MIN_GAP);
    setTrimEnd(Math.min(duration, next));
  };
  const resetAll = () => {
    setTrimStart(null);
    setTrimEnd(null);
  };

  // What we'll persist. Rules: literal full-clip values are stored as null
  // so we don't accumulate float drift across saves.
  const computeSavePayload = (): {
    start: number | null;
    end: number | null;
  } => {
    const max = duration;
    const start =
      trimStart === null || trimStart <= 0.05 ? null : Number(trimStart.toFixed(2));
    const end =
      trimEnd === null || trimEnd >= max - 0.05
        ? null
        : Number(trimEnd.toFixed(2));
    return { start, end };
  };

  const dirty =
    (trimStart ?? null) !== (currentTrimStart ?? null) ||
    (trimEnd ?? null) !== (currentTrimEnd ?? null);

  const save = async () => {
    if (!dirty) {
      onOpenChange(false);
      return;
    }
    setSaving(true);
    try {
      const { start, end } = computeSavePayload();
      await onSave(start, end);
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Échec');
    } finally {
      setSaving(false);
    }
  };

  // Visual track values for the kept-window band.
  const inDisplay = trimStart ?? 0;
  const outDisplay = trimEnd ?? duration;
  const pctIn = duration > 0 ? (inDisplay / duration) * 100 : 0;
  const pctOut = duration > 0 ? (outDisplay / duration) * 100 : 100;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Scissors className="size-4 text-primary" />
            Découper la vidéo
          </DialogTitle>
          <DialogDescription>
            Avance dans la vidéo, mets en pause au moment voulu, puis clique
            sur <strong>Marquer la fin ici</strong> (ou le début). La bande
            mise en évidence sur la timeline = le morceau qui sera conservé.
          </DialogDescription>
        </DialogHeader>

        {videoUrl ? (
          <div className="space-y-2">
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

            <div className="rounded-md border bg-muted/10 px-3 py-2">
              {/* Transport */}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => seek(currentTime - FRAME_STEP)}
                  className="rounded p-1 hover:bg-background"
                  title="Frame précédente"
                  disabled={saving || !blobUrl}
                >
                  <ChevronLeft className="size-4" />
                </button>
                <button
                  type="button"
                  onClick={togglePlay}
                  className="rounded bg-primary p-1.5 text-primary-foreground hover:opacity-90"
                  title={isPlaying ? 'Pause' : 'Lecture'}
                  disabled={saving || !blobUrl}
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
                  title="Frame suivante"
                  disabled={saving || !blobUrl}
                >
                  <ChevronRight className="size-4" />
                </button>
                <span className="ml-1 font-mono text-[11px] tabular-nums text-muted-foreground">
                  {formatTimecode(currentTime, FPS)}
                  <span className="mx-1 opacity-50">/</span>
                  {formatTimecode(duration, FPS)}
                </span>

                <div className="ml-auto flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={markIn}
                    disabled={saving || !blobUrl}
                    className="inline-flex items-center gap-1 rounded border bg-background px-2 py-1 text-[11px] hover:bg-background/70 disabled:opacity-40"
                    title="Définit le début de la zone conservée"
                  >
                    <Scissors className="size-3" /> Marquer le début ici
                  </button>
                  <button
                    type="button"
                    onClick={markOut}
                    disabled={saving || !blobUrl}
                    className="inline-flex items-center gap-1 rounded border border-primary/40 bg-primary/10 px-2 py-1 text-[11px] font-medium text-primary hover:bg-primary/20 disabled:opacity-40"
                    title="Définit la fin de la zone conservée"
                  >
                    <Scissors className="size-3" /> Marquer la fin ici
                  </button>
                </div>
              </div>

              {/* Scrubber + kept-window overlay */}
              <div className="relative mt-2">
                <input
                  type="range"
                  min={0}
                  max={duration || 0}
                  step={FRAME_STEP}
                  value={currentTime}
                  onChange={(e) => seek(Number(e.target.value))}
                  disabled={!duration || saving}
                  className={cn(
                    'h-1.5 w-full cursor-pointer appearance-none rounded-full bg-muted',
                    'accent-primary',
                  )}
                  aria-label="Position dans la vidéo"
                />
                {/* Kept-window band — purely visual, sits behind the slider's
                    track. Clipped to the slider's [0, duration] range. */}
                {duration > 0 && (
                  <div
                    aria-hidden
                    className="pointer-events-none absolute inset-x-0 top-1/2 -mt-[3px] h-1.5"
                  >
                    <div
                      className="absolute inset-y-0 rounded-full bg-primary/40"
                      style={{
                        left: `${pctIn}%`,
                        right: `${100 - pctOut}%`,
                      }}
                    />
                  </div>
                )}
              </div>

              {/* IN / OUT readout */}
              <div className="mt-2 flex items-center justify-between text-[11px] text-muted-foreground">
                <span className="font-mono tabular-nums">
                  Début :{' '}
                  <span className="text-foreground">
                    {formatTimecode(trimStart ?? 0, FPS)}
                  </span>
                  <span className="mx-2 opacity-50">→</span>
                  Fin :{' '}
                  <span className="text-foreground">
                    {formatTimecode(trimEnd ?? duration, FPS)}
                  </span>
                  <span className="mx-2 opacity-50">·</span>
                  Durée conservée :{' '}
                  <span className="text-foreground">
                    {((trimEnd ?? duration) - (trimStart ?? 0)).toFixed(2)}s
                  </span>
                </span>
                <button
                  type="button"
                  onClick={resetAll}
                  disabled={saving || (trimStart === null && trimEnd === null)}
                  className="inline-flex items-center gap-1 rounded border bg-background px-2 py-0.5 text-muted-foreground hover:bg-background/70 disabled:opacity-40"
                  title="Réinitialiser le découpage"
                >
                  <RotateCcw className="size-3" /> Reset
                </button>
              </div>
            </div>
          </div>
        ) : (
          <p className="rounded-md border border-dashed bg-muted/10 px-3 py-4 text-center text-xs text-muted-foreground">
            Aucune vidéo à découper.
          </p>
        )}

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={saving}
          >
            Annuler
          </Button>
          <Button
            type="button"
            onClick={save}
            disabled={!videoUrl || saving || !dirty}
          >
            {saving ? (
              <Spinner className="mr-1 size-3.5" />
            ) : (
              <Save className="mr-1 size-3.5" />
            )}
            Enregistrer le découpage
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
