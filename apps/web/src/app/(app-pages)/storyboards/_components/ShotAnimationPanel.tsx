'use client';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Spinner } from '@/components/ui/spinner';
import {
  animateShotAction,
  listVideoProvidersAction,
  pollShotAnimationAction,
} from '@/data/user/animate-shot';
import { AlertCircle, Film, Play } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import type { Shot, ShotVideo } from '../_domain/types';

interface ProviderOption {
  id: string;
  label: string;
  supportsResolution: boolean;
  resolutions: readonly string[];
}

interface ShotAnimationPanelProps {
  shot: Shot;
  /** Patch the reducer state so the panel reflects the latest video state. */
  onVideoPatch: (patch: Partial<ShotVideo>) => void;
}

const POLL_INTERVAL_MS = 6_000;

/**
 * Image-to-video for the shot's selected variant.
 * Hidden when the shot has no variants yet — nothing to animate.
 * Agnostic over provider: the server action routes via the AI registry.
 */
export function ShotAnimationPanel({
  shot,
  onVideoPatch,
}: ShotAnimationPanelProps) {
  const selected = shot.variants.find((v) => v.id === shot.selectedVariantId);
  const hasSelection = Boolean(selected);

  const defaultPrompt =
    shot.direction.action ||
    shot.dialogue ||
    'Subtle camera push-in, natural motion.';
  const [motionPrompt, setMotionPrompt] = useState(defaultPrompt);
  const [submitting, setSubmitting] = useState(false);

  // Provider picker — populated from the server (only providers with
  // credentials are exposed, so the user can't pick a dead one).
  const [providers, setProviders] = useState<ProviderOption[]>([]);
  const [providerId, setProviderId] = useState<string | undefined>(
    shot.video.provider ?? undefined,
  );
  const [resolution, setResolution] = useState<string | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await listVideoProvidersAction({});
        if (cancelled) return;
        const list = (res?.data ?? []).map((p) => ({
          id: p.id,
          label: p.label,
          supportsResolution: p.capabilities.supportedResolutions.length > 0,
          resolutions: p.capabilities.supportedResolutions,
        }));
        setProviders(list);
        // If the shot doesn't yet have a provider, default to the first
        // configured one — keeps the form deterministic.
        if (!providerId && list[0]) setProviderId(list[0].id);
      } catch {
        // Listing is best-effort; the server action itself will still pick
        // the env default if the user submits without a chosen provider.
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const currentProvider = providers.find((p) => p.id === providerId);

  const isPolling =
    shot.video.status === 'queued' || shot.video.status === 'processing';

  const pollTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Start polling when the shot transitions into queued/processing.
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
        const res = await pollShotAnimationAction({ shotId: shot.id });
        if (cancelled) return;
        if (res?.data) {
          onVideoPatch({
            status: res.data.status,
            url: res.data.videoUrl ?? null,
            jobId: res.data.jobId ?? null,
          });
        }
      } catch (err) {
        if (!cancelled) {
          onVideoPatch({
            status: 'error',
            error: err instanceof Error ? err.message : 'Polling échoué',
          });
        }
      }
      if (!cancelled && (shot.video.status === 'queued' || shot.video.status === 'processing')) {
        pollTimer.current = setTimeout(tick, POLL_INTERVAL_MS);
      }
    };

    pollTimer.current = setTimeout(tick, POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      if (pollTimer.current) clearTimeout(pollTimer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPolling, shot.id]);

  const animate = async () => {
    if (!hasSelection) {
      toast.error('Sélectionne une variante avant d\'animer.');
      return;
    }
    setSubmitting(true);
    onVideoPatch({ status: 'queued', error: null, url: null });
    try {
      const res = await animateShotAction({
        shotId: shot.id,
        motionPrompt: motionPrompt.trim() || defaultPrompt,
        aspectRatio: '9:16',
        // biome-ignore lint/suspicious/noExplicitAny: provider id narrowed server-side
        provider: providerId as any,
        // biome-ignore lint/suspicious/noExplicitAny: resolution narrowed server-side
        resolution: resolution as any,
      });
      if (res?.serverError) {
        onVideoPatch({ status: 'error', error: res.serverError });
        toast.error(res.serverError);
        return;
      }
      if (res?.data) {
        onVideoPatch({
          status: res.data.status,
          provider: res.data.provider,
          jobId: res.data.jobId ?? null,
          url: res.data.videoUrl ?? null,
        });
        if (res.data.status === 'ready') {
          toast.success('Vidéo prête');
        } else {
          toast.success('Animation lancée — la vidéo arrivera dans ~1 minute.');
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Animation échouée';
      onVideoPatch({ status: 'error', error: msg });
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  if (!hasSelection) {
    return null; // nothing to animate from
  }

  return (
    <div className="space-y-3 rounded-md border border-primary/20 bg-primary/5 p-3">
      <div className="flex items-center gap-2">
        <Film className="size-4 text-primary" />
        <p className="text-sm font-semibold">Animer la prise</p>
        <StatusBadge status={shot.video.status} />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor={`motion-${shot.id}`}>Mouvement (prompt court)</Label>
        <Input
          id={`motion-${shot.id}`}
          value={motionPrompt}
          onChange={(e) => setMotionPrompt(e.target.value)}
          placeholder="Ex: slow push-in, soft wind on hair"
          disabled={isPolling || submitting}
        />
      </div>

      {providers.length > 0 ? (
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1.5">
            <Label htmlFor={`provider-${shot.id}`}>Fournisseur</Label>
            <select
              id={`provider-${shot.id}`}
              className="h-9 w-full rounded-md border bg-background px-2 text-sm"
              value={providerId ?? ''}
              onChange={(e) => {
                setProviderId(e.target.value);
                setResolution(undefined);
              }}
              disabled={isPolling || submitting}
            >
              {providers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>
          {currentProvider?.supportsResolution ? (
            <div className="space-y-1.5">
              <Label htmlFor={`resolution-${shot.id}`}>Résolution</Label>
              <select
                id={`resolution-${shot.id}`}
                className="h-9 w-full rounded-md border bg-background px-2 text-sm"
                value={resolution ?? ''}
                onChange={(e) => setResolution(e.target.value || undefined)}
                disabled={isPolling || submitting}
              >
                <option value="">Auto</option>
                {currentProvider.resolutions.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
        </div>
      ) : null}

      {shot.video.url && shot.video.status === 'ready' ? (
        <video
          key={shot.video.url}
          src={shot.video.url}
          controls
          playsInline
          className="w-full rounded-md"
        />
      ) : isPolling ? (
        <div className="flex items-center gap-2 rounded-md border bg-background/60 px-3 py-2 text-xs text-muted-foreground">
          <Spinner className="size-3.5" />
          Génération en cours… on poll toutes les 6 s.
        </div>
      ) : shot.video.status === 'error' && shot.video.error ? (
        <div className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
          <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
          <span className="break-words">{shot.video.error}</span>
        </div>
      ) : null}

      <div className="flex items-center justify-between">
        <p className="text-[11px] text-muted-foreground">
          {shot.video.provider
            ? `Fournisseur : ${shot.video.provider}`
            : 'Modèle par défaut'}
        </p>
        <Button
          type="button"
          size="sm"
          variant={shot.video.url ? 'outline' : 'default'}
          onClick={animate}
          disabled={submitting || isPolling}
        >
          {submitting || isPolling ? (
            <>
              <Spinner className="mr-1 size-3.5" /> …
            </>
          ) : (
            <>
              <Play className="mr-1 size-3.5" />
              {shot.video.url ? 'Re-animer' : 'Animer'}
            </>
          )}
        </Button>
      </div>
    </div>
  );
}

function StatusBadge({ status }: { status: ShotVideo['status'] }) {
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
      className={`ml-auto rounded px-1.5 py-0.5 text-[10px] font-medium ${tone}`}
    >
      {label}
    </span>
  );
}
