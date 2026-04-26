'use client';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Spinner } from '@/components/ui/spinner';
import {
  animateSceneAction,
  pollSceneVideoAction,
  type SceneEditViewVideoState,
} from '@/data/user/scenes';
import { cn } from '@/lib/utils';
import { AlertCircle, Film, Play, RefreshCw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';

interface SceneVideoPanelProps {
  sceneId: string;
  projectId: string;
  /** True when Phase 1 has produced and the user has selected a keyframe. */
  hasKeyframe: boolean;
  initialVideo: SceneEditViewVideoState;
}

const POLL_INTERVAL_MS = 6_000;

/**
 * Phase 2 — animate the validated keyframe via the AI registry's video
 * provider (Kling by default). Mirrors the existing ShotAnimationPanel
 * pattern (storyboards) but operates on a Scene row instead of a Shot.
 *
 * UX :
 *   - Disabled until Phase 1 has selected an image.
 *   - Shows queued / processing badges with a spinner while polling.
 *   - Switches to a <video> player as soon as status flips to 'ready'.
 *   - Surfaces provider error verbatim (no GEMINI_API_KEY style obfuscation).
 */
export function SceneVideoPanel({
  sceneId,
  projectId,
  hasKeyframe,
  initialVideo,
}: SceneVideoPanelProps) {
  const [video, setVideo] = useState(initialVideo);
  const [submitting, setSubmitting] = useState(false);

  const isPolling =
    video.status === 'queued' || video.status === 'processing';
  const pollTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Polling loop — kicks off automatically when status transitions to a
  // pending state, and stops as soon as the job settles or errors.
  useEffect(() => {
    if (!isPolling) {
      if (pollTimer.current) {
        clearTimeout(pollTimer.current);
        pollTimer.current = null;
      }
      return;
    }
    let cancelled = false;
    const tick = async () => {
      if (cancelled) return;
      try {
        const res = await pollSceneVideoAction({ sceneId });
        if (cancelled) return;
        if (res?.data) {
          setVideo((prev) => ({
            ...prev,
            status: res.data.status,
            url: res.data.videoUrl ?? prev.url,
            jobId: res.data.jobId ?? prev.jobId,
          }));
        }
      } catch (err) {
        if (!cancelled) {
          setVideo((prev) => ({
            ...prev,
            status: 'error',
            error: err instanceof Error ? err.message : 'Polling échoué',
          }));
        }
      }
      if (!cancelled && pollTimer.current !== null) {
        pollTimer.current = setTimeout(tick, POLL_INTERVAL_MS);
      }
    };
    pollTimer.current = setTimeout(tick, POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      if (pollTimer.current) clearTimeout(pollTimer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPolling, sceneId]);

  const animate = async () => {
    if (!hasKeyframe) {
      toast.error(
        'Sélectionne une image-clé en Phase 1 avant d\'animer.',
      );
      return;
    }
    setSubmitting(true);
    setVideo((prev) => ({ ...prev, status: 'queued', error: null, url: null }));
    try {
      const res = await animateSceneAction({
        sceneId,
        durationSeconds: 5,
        aspectRatio: '9:16',
      });
      if (res?.serverError) {
        setVideo((prev) => ({
          ...prev,
          status: 'error',
          error: res.serverError ?? 'Erreur',
        }));
        toast.error(res.serverError);
        return;
      }
      if (res?.data) {
        setVideo((prev) => ({
          ...prev,
          status: res.data.status,
          provider: res.data.provider ?? prev.provider,
          jobId: res.data.jobId ?? null,
          url: res.data.videoUrl ?? null,
        }));
        if (res.data.status === 'ready') {
          toast.success('Vidéo prête');
        } else {
          toast.success(
            'Animation lancée — la vidéo arrive dans ~1 min.',
          );
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Échec';
      setVideo((prev) => ({ ...prev, status: 'error', error: msg }));
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2 text-sm">
              <Film className="size-4 text-primary" /> Vidéo de la scène
            </CardTitle>
            <p className="text-[11px] text-muted-foreground">
              Phase 2 : Kling anime l'image-clé validée. Le mouvement vient
              de l'action ; les personnages et le décor restent fidèles.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <StatusBadge status={video.status} />
            <Button
              type="button"
              size="sm"
              variant={video.url ? 'outline' : 'default'}
              onClick={animate}
              disabled={!hasKeyframe || submitting || isPolling}
            >
              {submitting || isPolling ? (
                <Spinner className="mr-1 size-3.5" />
              ) : video.url ? (
                <RefreshCw className="mr-1 size-3.5" />
              ) : (
                <Play className="mr-1 size-3.5" />
              )}
              {video.url ? 'Re-animer' : 'Animer'}
            </Button>
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-3">
        {!hasKeyframe && (
          <p className="rounded-md border border-dashed bg-muted/10 px-3 py-2 text-xs text-muted-foreground">
            Génère et sélectionne une image-clé en Phase 1 ci-dessus avant
            de lancer la vidéo.
          </p>
        )}

        {video.status === 'error' && video.error && (
          <p className="flex items-start gap-1.5 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
            <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
            <span className="break-words">{video.error}</span>
          </p>
        )}

        {video.url && video.status === 'ready' ? (
          <video
            key={video.url}
            src={video.url}
            controls
            playsInline
            className="w-full rounded-md"
          />
        ) : isPolling ? (
          <div className="flex items-center gap-2 rounded-md border bg-background/60 px-3 py-2 text-xs text-muted-foreground">
            <Spinner className="size-3.5" />
            Encodage en cours… on poll toutes les 6 s.
          </div>
        ) : null}

        <p className="text-[10px] text-muted-foreground">
          {video.provider ? `Fournisseur : ${video.provider}` : 'Provider par défaut'}
        </p>
      </CardContent>
    </Card>
  );
}

function StatusBadge({ status }: { status: SceneEditViewVideoState['status'] }) {
  if (status === 'idle') return null;
  const label =
    status === 'queued'
      ? 'En file'
      : status === 'processing'
        ? 'Encodage…'
        : status === 'ready'
          ? 'Prête'
          : 'Erreur';
  const tone =
    status === 'ready'
      ? 'bg-primary text-primary-foreground'
      : status === 'error'
        ? 'bg-destructive/20 text-destructive'
        : 'bg-muted text-muted-foreground';
  return (
    <span
      className={cn(
        'rounded px-1.5 py-0.5 text-[10px] font-medium',
        tone,
      )}
    >
      {label}
    </span>
  );
}
