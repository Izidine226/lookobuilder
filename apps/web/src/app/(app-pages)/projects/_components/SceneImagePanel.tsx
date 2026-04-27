'use client';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import {
  generateSceneImagesAction,
  importSceneImageAction,
  selectSceneImageAction,
  type SceneEditViewImageState,
  type SceneFrame,
} from '@/data/user/scenes';
import { extractLastFrameAsDataUrl } from './lib/extract-last-frame';
import { FramePickerDialog } from './FramePickerDialog';
import { resizeImageToDataUrl } from './lib/resize-image';
import { cn } from '@/lib/utils';
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronUp,
  Film,
  Image as ImageIcon,
  RefreshCw,
  Rewind,
  Sparkles,
  Upload,
} from 'lucide-react';
import Image from 'next/image';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';

interface SceneImagePanelProps {
  sceneId: string;
  projectId: string;
  /** Which keyframe this panel manages: opening or closing still. */
  frame: SceneFrame;
  initialImage: SceneEditViewImageState;
  /**
   * Catalog assets mentioned in the scene that lack a reference photo.
   * When non-empty, the generation button is disabled and a yellow banner
   * surfaces the gap so the user fixes it via the LibraryPanel modal first.
   */
  missingReferences?: Array<{ kind: 'character' | 'location'; name: string }>;
  /** Previous scene's final video URL. When set on a `frame="start"` panel,
   *  a "Reprendre depuis la fin" button extracts the last frame and sets
   *  it as the start image for visual continuity between scenes. */
  previousVideoUrl?: string | null;
}

const FRAME_LABEL: Record<SceneFrame, { title: string; emptyHint: string }> = {
  start: {
    title: 'Image de départ',
    emptyHint: 'Premier instant de la scène — la base d\'où Kling part.',
  },
  end: {
    title: 'Image d\'arrivée',
    emptyHint: 'Dernier instant de la scène — la cible vers laquelle Kling interpole.',
  },
};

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
  frame,
  initialImage,
  missingReferences = [],
  previousVideoUrl = null,
}: SceneImagePanelProps) {
  const label = FRAME_LABEL[frame];
  const [isImportingPrev, setIsImportingPrev] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [image, setImage] = useState(initialImage);
  const [count, setCount] = useState<number>(2);
  const [isGenerating, setIsGenerating] = useState(false);
  const [hint, setHint] = useState(initialImage.hint ?? '');
  const [hintOpen, setHintOpen] = useState((initialImage.hint ?? '').length > 0);
  const [isImporting, setIsImporting] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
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
      const res = await generateSceneImagesAction({
        sceneId,
        frame,
        count,
        hint,
      });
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

  const importFile = async (file: File) => {
    if (!file.type.startsWith('image/')) {
      toast.error('Ce n\'est pas une image');
      return;
    }
    setIsImporting(true);
    try {
      const dataUrl = await resizeImageToDataUrl(file);
      const res = await importSceneImageAction({
        sceneId,
        projectId,
        frame,
        imageUrl: dataUrl,
      });
      if (res?.serverError) {
        toast.error(res.serverError);
        return;
      }
      const url = res?.data?.url ?? dataUrl;
      setImage((prev) => ({
        ...prev,
        status: 'ready',
        selectedUrl: url,
        variants: [
          { url, createdAt: Date.now() },
          ...prev.variants.filter((v) => v.url !== url),
        ].slice(0, 12),
        error: null,
      }));
      toast.success('Image importée et sélectionnée');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Échec de l\'import');
    } finally {
      setIsImporting(false);
    }
  };

  const persistImportedDataUrl = async (
    dataUrl: string,
    successMsg: string,
  ) => {
    const res = await importSceneImageAction({
      sceneId,
      projectId,
      frame,
      imageUrl: dataUrl,
    });
    if (res?.serverError) {
      toast.error(res.serverError);
      return;
    }
    const url = res?.data?.url ?? dataUrl;
    setImage((prev) => ({
      ...prev,
      status: 'ready',
      selectedUrl: url,
      variants: [
        { url, createdAt: Date.now() },
        ...prev.variants.filter((v) => v.url !== url),
      ].slice(0, 12),
      error: null,
    }));
    toast.success(successMsg);
  };

  const importFromPrevious = async () => {
    if (!previousVideoUrl) return;
    setIsImportingPrev(true);
    try {
      const dataUrl = await extractLastFrameAsDataUrl(previousVideoUrl);
      await persistImportedDataUrl(
        dataUrl,
        'Dernière image de la scène précédente importée',
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Échec de la récupération');
    } finally {
      setIsImportingPrev(false);
    }
  };

  // Auto-prefill from the previous scene's video tail. Triggers once when
  // we land on a fresh scene whose start frame is empty and the previous
  // scene already has a finished clip — saves the user a click and keeps
  // visual continuity by default. The manual button still works for retries.
  const autoPrefilledRef = useRef(false);
  useEffect(() => {
    if (autoPrefilledRef.current) return;
    if (frame !== 'start') return;
    if (!previousVideoUrl) return;
    if (image.selectedUrl) return;
    if (image.variants.length > 0) return;
    if (image.status === 'generating') return;
    autoPrefilledRef.current = true;
    void importFromPrevious();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frame, previousVideoUrl, sceneId]);

  const select = async (url: string) => {
    const previous = image.selectedUrl;
    setImage((prev) => ({ ...prev, selectedUrl: url }));
    const res = await selectSceneImageAction({ sceneId, projectId, frame, url });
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
              <ImageIcon className="size-4 text-primary" /> {label.title}
            </CardTitle>
            <p className="text-[11px] text-muted-foreground">
              {label.emptyHint}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {frame === 'start' && previousVideoUrl && (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={importFromPrevious}
                  disabled={isImportingPrev || isImporting || isGenerating}
                  title="Récupérer la dernière image de la vidéo de la scène précédente"
                >
                  {isImportingPrev ? (
                    <Spinner className="mr-1 size-3.5" />
                  ) : (
                    <Rewind className="mr-1 size-3.5" />
                  )}
                  Dernière frame
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setPickerOpen(true)}
                  disabled={isImportingPrev || isImporting || isGenerating}
                  title="Scrubber dans la vidéo précédente et choisir n'importe quelle frame"
                >
                  <Film className="mr-1 size-3.5" />
                  Choisir une frame
                </Button>
              </>
            )}
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => fileRef.current?.click()}
              disabled={isImporting || isGenerating}
              title="Importer ta propre image (bypass Phase 1)"
            >
              {isImporting ? (
                <Spinner className="mr-1 size-3.5" />
              ) : (
                <Upload className="mr-1 size-3.5" />
              )}
              Importer
            </Button>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void importFile(f);
                e.target.value = '';
              }}
            />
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

        {/* Hint IA — collapsible. Persisted on the scene; appended to the
            Phase 1 prompt as 'Notes additionnelles'. Lets the user iterate
            on the keyframe ('plus triste', 'lumière dorée', 'plan large')
            without rewriting the canonical action / dialogue. */}
        <div className="rounded-md border bg-muted/10">
          <button
            type="button"
            onClick={() => setHintOpen((v) => !v)}
            className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs"
          >
            <span className="flex items-center gap-1.5 font-medium">
              <Sparkles className="size-3 text-primary" />
              Notes pour l'IA
              {hint.trim() && (
                <span className="rounded bg-primary/15 px-1 text-[10px] text-primary">
                  actif
                </span>
              )}
            </span>
            {hintOpen ? (
              <ChevronUp className="size-3.5 text-muted-foreground" />
            ) : (
              <ChevronDown className="size-3.5 text-muted-foreground" />
            )}
          </button>
          {hintOpen && (
            <div className="space-y-2 border-t px-3 py-2">
              <Label
                htmlFor="scene-image-hint"
                className="sr-only"
              >
                Notes IA
              </Label>
              <Textarea
                id="scene-image-hint"
                value={hint}
                onChange={(e) => setHint(e.target.value)}
                rows={2}
                placeholder={`Ex : "lumière dorée du soir", "Marie au premier plan, l'air triste", "plan plus large", "couleurs désaturées"`}
                className="text-xs"
              />
              <p className="text-[10px] text-muted-foreground">
                Ces notes s'ajoutent au prompt de Phase 1 pour orienter le
                rendu sans réécrire l'action. Persistées avec la scène.
              </p>
            </div>
          )}
        </div>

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
      {frame === 'start' && previousVideoUrl && (
        <FramePickerDialog
          videoUrl={previousVideoUrl}
          open={pickerOpen}
          onOpenChange={setPickerOpen}
          onPick={(dataUrl) =>
            persistImportedDataUrl(dataUrl, 'Frame capturée et importée')
          }
        />
      )}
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
