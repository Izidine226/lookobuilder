'use client';

import { Button } from '@/components/ui/button';
import '../_components/scene-editor.css';
import { Label } from '@/components/ui/label';
import { Spinner } from '@/components/ui/spinner';
import {
  enhanceImagePromptAction,
  generateSceneImagesAction,
  importSceneImageAction,
  selectSceneImageAction,
  type SceneEditViewImageState,
  type SceneFrame,
} from '@/data/user/scenes';
import { EpisodeImageGalleryDialog } from './EpisodeImageGalleryDialog';
import { extractLastFrameAsDataUrl } from './lib/extract-last-frame';
import { FramePickerDialog } from './FramePickerDialog';
import { ActionCostHint } from '../../_components/ActionCostHint';
import { MediaLightbox } from './MediaLightbox';
import { SceneImageEditDialog } from './SceneImageEditDialog';
import { MentionTextarea, type MentionOption } from './MentionTextarea';
import { resizeImageToDataUrl } from './lib/resize-image';
import { cn } from '@/lib/utils';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  Download,
  Film,
  Image as ImageIcon,
  Images,
  Loader2,
  Maximize2,
  MoreVertical,
  Plus,
  RefreshCw,
  Rewind,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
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
  /** Previous scene's user-set trim end (seconds), if any. Drives where
   *  the last-frame extractor seeks to, so the next scene picks up the
   *  KEPT tail instead of the file's literal last frame. */
  previousVideoTrimEnd?: number | null;
  /** Project catalog (characters + locations) for @-mention autocomplete
   *  in the IA hint textarea. */
  mentionOptions?: MentionOption[];
  /**
   * Called before every generation. Parent uses this to flush pending text
   * edits to the DB — the server-side generator reads action/dialogue/plan
   * from the scene row, not from React state. If this throws, generation
   * is aborted.
   */
  onBeforeGenerate?: () => Promise<void>;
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
  previousVideoTrimEnd = null,
  mentionOptions = [],
  onBeforeGenerate,
}: SceneImagePanelProps) {
  const label = FRAME_LABEL[frame];
  const [isImportingPrev, setIsImportingPrev] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [image, setImage] = useState(initialImage);
  const [count, setCount] = useState<number>(2);
  const [isGenerating, setIsGenerating] = useState(false);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [hint, setHint] = useState(initialImage.hint ?? '');
  const [isImporting, setIsImporting] = useState(false);
  const [isEnhancing, setIsEnhancing] = useState(false);
  const canEnhance = Boolean(image.selectedUrl) && !isEnhancing && !isGenerating;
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
      // Flush any unsaved text edits first — the server reads from the DB.
      if (onBeforeGenerate) {
        try {
          await onBeforeGenerate();
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Sauvegarde impossible';
          setImage((prev) => ({ ...prev, status: 'error', error: msg }));
          toast.error(msg);
          return;
        }
      }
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
      const dataUrl = await extractLastFrameAsDataUrl(previousVideoUrl, {
        // Honour the user-set trim end on the previous scene's video so
        // we extract the last KEPT frame, not the file's literal last frame.
        effectiveEndSeconds: previousVideoTrimEnd ?? undefined,
      });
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

  // NOTE: l'auto-prefill depuis la dernière frame de la scène précédente a
  // été retiré (test report 2026-04-30 §2). Imposer cette image par défaut
  // était une erreur métier : un changement de plan / d'angle / de lieu
  // entre deux scènes est la norme, pas l'exception.
  // L'utilisateur garde la main via les boutons « Dernière frame »,
  // « Choisir une frame » et « Galerie » pour récupérer une image
  // explicitement quand il en a besoin.

  /**
   * Reuse an image picked from another scene of the same episode. We route
   * through importSceneImageAction so the URL gets appended to the current
   * scene's variants and persisted as the chosen frame — exactly the same
   * end state as a manual upload, but without re-downloading the asset.
   */
  const pickFromGallery = async (url: string) => {
    setIsImporting(true);
    try {
      const res = await importSceneImageAction({
        sceneId,
        projectId,
        frame,
        imageUrl: url,
      });
      if (res?.serverError) {
        toast.error(res.serverError);
        return;
      }
      const finalUrl = res?.data?.url ?? url;
      setImage((prev) => ({
        ...prev,
        status: 'ready',
        selectedUrl: finalUrl,
        variants: [
          { url: finalUrl, createdAt: Date.now() },
          ...prev.variants.filter((v) => v.url !== finalUrl),
        ].slice(0, 12),
        error: null,
      }));
      toast.success('Image réutilisée depuis la galerie');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Échec');
    } finally {
      setIsImporting(false);
    }
  };

  const enhancePrompt = async () => {
    if (!image.selectedUrl) {
      toast.error('Sélectionne une variante avant d\'améliorer le prompt.');
      return;
    }
    setIsEnhancing(true);
    try {
      const res = await enhanceImagePromptAction({
        sceneId,
        frame,
        userPrompt: hint,
      });
      if (res?.serverError) {
        toast.error(res.serverError);
        return;
      }
      const next = res?.data?.enhancedPrompt?.trim();
      if (!next) {
        toast.error('Aucun prompt amélioré renvoyé.');
        return;
      }
      setHint(next);
      toast.success('Prompt amélioré — relis avant de re-générer.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Échec de l\'amélioration');
    } finally {
      setIsEnhancing(false);
    }
  };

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
    <div className="se-content-card flex flex-col h-full">
      <div className="se-content-card-header pb-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className={cn('se-icon-badge', frame === 'start' ? 'bg-blue-500/10 text-blue-500 border-blue-500/20' : 'bg-orange-500/10 text-orange-500 border-orange-500/20')}>
              <ImageIcon className="size-3.5" />
            </span>
            <div>
              <h3 className="text-sm font-semibold">{label.title}</h3>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                {label.emptyHint}
              </p>
            </div>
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
              onClick={() => setGalleryOpen(true)}
              disabled={isImporting || isGenerating}
              title="Choisir parmi les images déjà générées dans cet épisode"
            >
              <Images className="mr-1 size-3.5" />
              Galerie
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setEditOpen(true)}
              disabled={isImporting || isGenerating}
              title={
                image.selectedUrl
                  ? "Repositionner la caméra ou ajouter un élément à l'image sélectionnée"
                  : 'Générer une image manuellement avec un prompt et des références'
              }
            >
              <Wand2 className="mr-1 size-3.5" />
              Éditer
            </Button>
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
      </div>

      <div className="se-content-card-body flex flex-col flex-1 space-y-4 p-4">
        {frame === 'end' && (
          <p className="rounded-md border border-primary/30 bg-primary/5 px-3 py-2 text-[11px] text-primary">
            💡 Si une image de <strong>départ</strong> est déjà sélectionnée
            dans la scène, elle est automatiquement passée à l'IA comme
            ancrage de continuité (mêmes personnages, même décor, même
            cadrage). Tu obtiens un instant <em>postérieur</em> du même plan,
            pas une image inventée.
          </p>
        )}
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

        {/* Prompt zone — toujours visible. Persistée sur la scène ;
            ajoutée au prompt Nano Banana en plus du frame-orientation hint.
            Permet d'itérer sur le rendu (« plus triste », « lumière dorée »,
            « plan large ») sans toucher l'action / dialogue canoniques. */}
        <div className="rounded-md border bg-muted/10 p-3">
          <div className="flex items-center justify-between gap-2">
            <Label
              htmlFor={`scene-image-hint-${frame}`}
              className="flex items-center gap-1.5 text-xs"
            >
              <Sparkles className="size-3 text-primary" />
              Prompt pour l'IA
              {hint.trim() && (
                <span className="rounded bg-primary/15 px-1 text-[10px] text-primary">
                  actif
                </span>
              )}
            </Label>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={enhancePrompt}
              disabled={!canEnhance}
              title={
                image.selectedUrl
                  ? 'L\'IA analyse l\'image sélectionnée et réécrit ton prompt avec les positions exactes des personnages'
                  : 'Sélectionne une variante d\'abord'
              }
              className="h-7 px-2 text-[11px]"
            >
              {isEnhancing ? (
                <Spinner className="mr-1 size-3" />
              ) : (
                <Wand2 className="mr-1 size-3" />
              )}
              Améliorer
              <ActionCostHint feature="enhance_prompt" />
            </Button>
          </div>
          <MentionTextarea
            id={`scene-image-hint-${frame}`}
            value={hint}
            onChange={setHint}
            options={mentionOptions}
            rows={5}
            placeholder={
              frame === 'start'
                ? `Ex : "@Marie au premier plan, l'air triste", "lumière dorée du soir", "plan plus large", "couleurs désaturées"`
                : `Ex : "@Marie referme le portefeuille, regard baissé", "@Paul s'éloigne, dos à la caméra", "lumière qui s'éteint"`
            }
            className="mt-1 text-xs"
          />
          <p className="mt-1 text-[10px] text-muted-foreground">
            {frame === 'start'
              ? 'Décris la posture / l\'attitude au DÉBUT de la scène. Tape '
              : 'Décris ce qui se passe à la FIN de la scène (geste accompli, expression conclusive, position finale). Tape '}
            <code>@</code> pour mentionner un personnage. Persisté avec la scène.
          </p>
        </div>

        {image.variants.length === 0 ? (
          <EmptyHint isGenerating={isGenerating} />
        ) : (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4">
            {image.variants.map((v) => {
              const selected = v.url === image.selectedUrl;
              return (
                <button
                  key={v.url.slice(0, 64) + v.createdAt}
                  type="button"
                  onClick={() => setLightboxUrl(v.url)}
                  className={cn(
                    'group relative aspect-[9/16] overflow-hidden rounded-lg transition-all duration-300 border-2',
                    selected
                      ? 'border-primary ring-4 ring-primary/20 shadow-[0_0_20px_rgba(var(--primary),0.3)] scale-[1.02]'
                      : 'border-white/5 hover:border-primary/50 hover:shadow-[0_0_15px_rgba(var(--primary),0.2)] hover:-translate-y-0.5 opacity-80 hover:opacity-100 grayscale-[0.2] hover:grayscale-0',
                  )}
                  aria-pressed={selected}
                  title="Agrandir l'image"
                >
                  <Image
                    src={v.url}
                    alt="Variante"
                    fill
                    sizes="(max-width: 640px) 50vw, 200px"
                    className="object-cover"
                    unoptimized
                  />
                  <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                    <Maximize2 className="size-6 text-white drop-shadow-md" />
                  </div>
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
      </div>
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
      <EpisodeImageGalleryDialog
        sceneId={sceneId}
        targetFrame={frame}
        open={galleryOpen}
        onOpenChange={setGalleryOpen}
        onPick={pickFromGallery}
      />
      <SceneImageEditDialog
        sceneId={sceneId}
        projectId={projectId}
        frame={frame}
        sourceUrl={image.selectedUrl}
        mentionOptions={mentionOptions}
        open={editOpen}
        onOpenChange={setEditOpen}
        onApplied={(newUrl) => {
          // The action already persisted the new variant + selected it.
          // Mirror that into local state so the panel reflects it without
          // a full page refresh.
          setImage((prev) => ({
            ...prev,
            status: 'ready',
            selectedUrl: newUrl,
            variants: [
              { url: newUrl, createdAt: Date.now() },
              ...prev.variants.filter((v) => v.url !== newUrl),
            ].slice(0, 12),
            error: null,
          }));
        }}
      />

      <MediaLightbox
        open={!!lightboxUrl}
        onOpenChange={(open) => {
          if (!open) setLightboxUrl(null);
        }}
        url={lightboxUrl}
        title="Aperçu de l'image clé"
        onDownload={() => {
          if (!lightboxUrl) return;
          const a = document.createElement('a');
          a.href = lightboxUrl;
          a.download = `scene-image-${frame}.png`;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
        }}
        actions={
          lightboxUrl ? (
            <Button
              onClick={() => {
                select(lightboxUrl);
                setLightboxUrl(null);
                toast.success('Image sélectionnée pour la scène');
              }}
              className={cn(
                "rounded-full px-8 shadow-lg font-semibold",
                image.selectedUrl === lightboxUrl ? "bg-green-600 hover:bg-green-700" : ""
              )}
            >
              {image.selectedUrl === lightboxUrl ? (
                <>
                  <CheckCircle2 className="mr-2 size-4" /> Sélectionnée
                </>
              ) : (
                'Sélectionner cette image'
              )}
            </Button>
          ) : undefined
        }
      />
    </div>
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
