'use client';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Spinner } from '@/components/ui/spinner';
import {
  generateSceneImagesAction,
  selectSceneImageAction,
  type SceneEditViewImageState,
} from '@/data/user/scenes';
import { cn } from '@/lib/utils';
import {
  AlertCircle,
  Check,
  Image as ImageIcon,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import Image from 'next/image';
import { useState } from 'react';
import { toast } from 'sonner';

interface SceneImagePanelProps {
  sceneId: string;
  projectId: string;
  initialImage: SceneEditViewImageState;
  /**
   * Catalog assets mentioned in the scene that lack a reference photo.
   * When non-empty, the generation button is disabled and a yellow banner
   * surfaces the gap so the user fixes it via the LibraryPanel modal first.
   */
  missingReferences?: Array<{ kind: 'character' | 'location'; name: string }>;
}

const COUNT_OPTIONS = [1, 2, 3, 4] as const;

/**
 * Phase 1 of the production pipeline : generate the scene's keyframe with
 * Nano Banana Pro. The user picks one variant; that selection becomes the
 * source for the (future) Kling image-to-video step.
 *
 * Local state only — the panel optimistically updates after each action
 * action returns success, so the page doesn't need a full reload.
 */
export function SceneImagePanel({
  sceneId,
  projectId,
  initialImage,
  missingReferences = [],
}: SceneImagePanelProps) {
  const [image, setImage] = useState(initialImage);
  const [count, setCount] = useState<number>(2);
  const [isGenerating, setIsGenerating] = useState(false);
  const blocked = missingReferences.length > 0;

  const generate = async () => {
    if (blocked) {
      toast.error(
        `Photos de référence manquantes : ${missingReferences.map((m) => m.name).join(', ')}.`,
      );
      return;
    }
    setIsGenerating(true);
    setImage((prev) => ({ ...prev, status: 'generating', error: null }));
    try {
      const res = await generateSceneImagesAction({ sceneId, count });
      if (res?.serverError) {
        setImage((prev) => ({
          ...prev,
          status: 'error',
          error: res.serverError ?? 'Erreur',
        }));
        toast.error(res.serverError);
        return;
      }
      const fresh = res?.data?.variants ?? [];
      setImage((prev) => ({
        ...prev,
        status: 'ready',
        selectedUrl: prev.selectedUrl ?? fresh[0]?.url ?? null,
        variants: [...fresh, ...prev.variants].slice(0, 12),
        error: null,
      }));
      toast.success(`${fresh.length} variante(s) générée(s)`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Échec';
      setImage((prev) => ({ ...prev, status: 'error', error: msg }));
      toast.error(msg);
    } finally {
      setIsGenerating(false);
    }
  };

  const select = async (url: string) => {
    const previous = image.selectedUrl;
    setImage((prev) => ({ ...prev, selectedUrl: url }));
    const res = await selectSceneImageAction({ sceneId, projectId, url });
    if (res?.serverError) {
      setImage((prev) => ({ ...prev, selectedUrl: previous }));
      toast.error(res.serverError);
    } else {
      toast.success('Variante sélectionnée');
    }
  };

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2 text-sm">
              <ImageIcon className="size-4 text-primary" /> Image-clé de la scène
            </CardTitle>
            <p className="text-[11px] text-muted-foreground">
              Phase 1 : Nano Banana Pro compose la scène en image fixe à
              partir de l'action + des photos des personnages présents.
              Valide visuellement avant de passer à la vidéo.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <CountPicker count={count} onChange={setCount} disabled={isGenerating} />
            <Button
              type="button"
              size="sm"
              onClick={generate}
              disabled={isGenerating || blocked}
              title={
                blocked
                  ? `Ajoute d'abord les photos de référence manquantes : ${missingReferences
                      .map((m) => m.name)
                      .join(', ')}`
                  : undefined
              }
            >
              {isGenerating ? (
                <Spinner className="mr-1 size-3.5" />
              ) : image.variants.length === 0 ? (
                <Sparkles className="mr-1 size-3.5" />
              ) : (
                <RefreshCw className="mr-1 size-3.5" />
              )}
              {image.variants.length === 0 ? 'Générer' : 'Re-générer'}
            </Button>
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-3">
        {blocked && (
          <div className="rounded-md border border-yellow-500/40 bg-yellow-500/5 p-3 text-xs">
            <p className="flex items-start gap-1.5 font-medium text-yellow-700 dark:text-yellow-400">
              <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
              <span>
                Photos de référence manquantes — la cohérence visuelle ne sera
                pas garantie.
              </span>
            </p>
            <ul className="mt-1.5 space-y-0.5 pl-5">
              {missingReferences.map((m) => (
                <li key={`${m.kind}-${m.name}`} className="text-yellow-700/90 dark:text-yellow-400/90">
                  <span className="font-mono">@{m.name}</span>{' '}
                  <span className="text-[10px] uppercase opacity-70">
                    {m.kind === 'character' ? 'perso' : 'lieu'}
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-[11px] text-muted-foreground">
              Clique sur la tuile correspondante dans la <strong>Bibliothèque</strong>{' '}
              à droite pour ajouter une photo (upload ou générée par IA).
            </p>
          </div>
        )}

        {image.status === 'error' && image.error && (
          <p className="flex items-start gap-1.5 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
            <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
            <span className="break-words">{image.error}</span>
          </p>
        )}

        {image.variants.length === 0 ? (
          <EmptyHint isGenerating={isGenerating} />
        ) : (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {image.variants.map((v) => {
              const selected = v.url === image.selectedUrl;
              return (
                <button
                  key={v.url.slice(0, 64) + v.createdAt}
                  type="button"
                  onClick={() => select(v.url)}
                  className={cn(
                    'group relative aspect-[9/16] overflow-hidden rounded-md border-2 transition',
                    selected
                      ? 'border-primary ring-2 ring-primary/40'
                      : 'border-transparent hover:border-muted-foreground/30',
                  )}
                  aria-pressed={selected}
                  title={selected ? 'Variante sélectionnée' : 'Cliquer pour sélectionner'}
                >
                  <Image
                    src={v.url}
                    alt="Variante"
                    fill
                    sizes="(max-width: 640px) 50vw, 200px"
                    className="object-cover"
                    unoptimized
                  />
                  {selected && (
                    <span className="absolute right-1 top-1 inline-flex size-5 items-center justify-center rounded-full bg-primary text-primary-foreground shadow">
                      <Check className="size-3" />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function CountPicker({
  count,
  onChange,
  disabled,
}: {
  count: number;
  onChange: (n: number) => void;
  disabled: boolean;
}) {
  return (
    <div className="flex items-center gap-1 rounded-md border bg-muted/20 p-0.5">
      <span className="px-1.5 text-[10px] uppercase text-muted-foreground">
        N
      </span>
      {COUNT_OPTIONS.map((n) => (
        <button
          key={n}
          type="button"
          onClick={() => onChange(n)}
          disabled={disabled}
          className={cn(
            'rounded px-2 py-0.5 text-xs tabular-nums transition',
            count === n
              ? 'bg-primary text-primary-foreground'
              : 'text-muted-foreground hover:bg-background',
            disabled && 'opacity-50',
          )}
        >
          {n}
        </button>
      ))}
    </div>
  );
}

function EmptyHint({ isGenerating }: { isGenerating: boolean }) {
  return (
    <div className="flex aspect-[9/3] items-center justify-center rounded-md border-2 border-dashed bg-muted/10 text-xs text-muted-foreground">
      {isGenerating ? (
        <span className="flex items-center gap-2">
          <Spinner className="size-4" /> Composition en cours…
        </span>
      ) : (
        <span>
          Aucune variante. Clique sur <strong>Générer</strong> pour composer
          une image à partir de l'action et du cast.
        </span>
      )}
    </div>
  );
}
