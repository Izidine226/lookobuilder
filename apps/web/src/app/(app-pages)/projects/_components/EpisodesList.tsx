'use client';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import {
  createEpisodeAction,
  deleteEpisodeAction,
  updateEpisodeAction,
} from '@/data/user/projects';
import {
  animateEpisodeAction,
<<<<<<< HEAD
  appendSceneToEpisodeAction,
  deleteSceneAction,
=======
  exportEpisodeGrokPromptsAction,
>>>>>>> 7db9430 (Améliore le pipeline de génération de scènes : export scene)
  generateEpisodeImagesAction,
} from '@/data/user/scenes';
import { cn } from '@/lib/utils';
import {
  ChevronDown,
  ChevronRight,
  Download,
  FilmIcon,
  Image as ImageIcon,
  Pencil,
  Play,
  Plus,
  Trash2,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, useTransition } from 'react';
import { toast } from 'sonner';
import type { ProjectEpisode, ProjectScene } from '../_domain/types';

interface EpisodesListProps {
  projectId: string;
  episodes: ProjectEpisode[];
}

/**
 * Project hub — primary view. Lists episodes with their scenes nested inside,
 * collapsible. Each scene links to the scene editor.
 *
 * Design choice: scenes don't have their own page — they live under their
 * episode visually, but the scene editor URL stays /projects/[id]/scenes/[id]
 * (sceneId is globally unique, no need to encode the episode in the URL).
 */
export function EpisodesList({ projectId, episodes }: EpisodesListProps) {
  const router = useRouter();
  // Display newest first (descending order). The latest episode is what the
  // user just worked on / extended, so it lands at the top.
  const ordered = [...episodes].sort((a, b) => b.order - a.order);
  // Default: only the latest episode is expanded. Older ones stay folded so
  // the "thread" stays scannable. The user can open them on demand.
  const [openEpisodes, setOpenEpisodes] = useState<Set<string>>(
    () => new Set(ordered[0] ? [ordered[0].id] : []),
  );
  // Whenever the latest episode changes (e.g. user just added one), make
  // sure it's expanded so they see their fresh content immediately.
  const latestId = ordered[0]?.id;
  useEffect(() => {
    if (!latestId) return;
    setOpenEpisodes((prev) => {
      if (prev.has(latestId)) return prev;
      const next = new Set(prev);
      next.add(latestId);
      return next;
    });
  }, [latestId]);
  const [isCreating, startCreating] = useTransition();

  const toggle = (id: string) =>
    setOpenEpisodes((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const addEpisode = () =>
    startCreating(async () => {
      const res = await createEpisodeAction({ projectId });
      if (res?.serverError) {
        toast.error(res.serverError);
        return;
      }
      toast.success('Épisode créé');
      router.refresh();
    });

  if (episodes.length === 0) {
    return (
      <Card className="border-dashed">
        <CardContent className="flex flex-col items-center gap-3 p-8 text-center">
          <FilmIcon className="size-8 text-muted-foreground" />
          <p className="text-sm text-muted-foreground">
            Aucun épisode dans ce projet.
          </p>
          <Button onClick={addEpisode} disabled={isCreating}>
            {isCreating ? (
              <Spinner className="mr-1 size-4" />
            ) : (
              <Plus className="mr-1 size-4" />
            )}
            Créer un épisode
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-3">
      {/* Add button at the top — new episodes land here (newest first). */}
      <div className="flex justify-center">
        <Button
          variant="outline"
          size="sm"
          onClick={addEpisode}
          disabled={isCreating}
        >
          {isCreating ? (
            <Spinner className="mr-1 size-4" />
          ) : (
            <Plus className="mr-1 size-4" />
          )}
          Ajouter un épisode
        </Button>
      </div>

      {ordered.map((ep) => (
        <EpisodeCard
          key={ep.id}
          projectId={projectId}
          episode={ep}
          isOpen={openEpisodes.has(ep.id)}
          onToggle={() => toggle(ep.id)}
        />
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Episode card — collapsible header + nested scenes
// ---------------------------------------------------------------------------

function EpisodeCard({
  projectId,
  episode,
  isOpen,
  onToggle,
}: {
  projectId: string;
  episode: ProjectEpisode;
  isOpen: boolean;
  onToggle: () => void;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [draftTitle, setDraftTitle] = useState(episode.title);
  const [isPending, startTransition] = useTransition();

  const saveTitle = () => {
    const t = draftTitle.trim();
    if (!t || t === episode.title) {
      setEditing(false);
      return;
    }
    startTransition(async () => {
      const res = await updateEpisodeAction({
        id: episode.id,
        projectId,
        title: t,
      });
      if (res?.serverError) {
        toast.error(res.serverError);
      } else {
        toast.success('Titre mis à jour');
        setEditing(false);
        router.refresh();
      }
    });
  };

  const remove = () => {
    if (
      !confirm(
        `Supprimer "${episode.title}" et ses ${episode.scenes.length} scène(s) ?`,
      )
    )
      return;
    startTransition(async () => {
      const res = await deleteEpisodeAction({ id: episode.id, projectId });
      if (res?.serverError) {
        toast.error(res.serverError);
      } else {
        toast.success('Épisode supprimé');
        router.refresh();
      }
    });
  };

  const [isBulkGenerating, setIsBulkGenerating] = useState(false);
  const [isBulkAnimating, setIsBulkAnimating] = useState(false);
  const [isExportingPrompts, setIsExportingPrompts] = useState(false);

  const generateAllImages = async () => {
    if (
      !confirm(
        `Générer les images-clés pour ${episode.scenes.length} scène(s) ?\n\n` +
          `Les scènes qui ont déjà une image validée sont ignorées.\n` +
          `Tu pourras choisir ta variante préférée scène par scène ensuite.`,
      )
    ) {
      return;
    }
    setIsBulkGenerating(true);
    const loading = toast.loading('Phase 1 : génération en cours…');
    try {
      const res = await generateEpisodeImagesAction({
        episodeId: episode.id,
        count: 2,
      });
      if (res?.serverError) {
        toast.error(res.serverError, { id: loading });
        return;
      }
      const data = res?.data;
      if (data) {
        const errCount = data.errors.length;
        toast.success(
          `${data.generated} scène(s) générée(s)` +
            (data.skipped ? ` · ${data.skipped} ignorée(s)` : '') +
            (errCount ? ` · ${errCount} échec(s)` : ''),
          { id: loading },
        );
        if (errCount > 0) {
          for (const e of data.errors) {
            toast.error(`${e.sceneId.slice(0, 8)}… : ${e.message}`);
          }
        }
        router.refresh();
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Échec', { id: loading });
    } finally {
      setIsBulkGenerating(false);
    }
  };

  const animateAll = async () => {
    if (
      !confirm(
        `Animer toutes les scènes validées de l'épisode ?\n\n` +
          `Seules les scènes qui ont une image-clé sélectionnée et ne sont pas\n` +
          `déjà animées seront soumises à Kling.`,
      )
    ) {
      return;
    }
    setIsBulkAnimating(true);
    const loading = toast.loading('Phase 2 : Kling en file…');
    try {
      const res = await animateEpisodeAction({
        episodeId: episode.id,
        durationSeconds: 10,
      });
      if (res?.serverError) {
        toast.error(res.serverError, { id: loading });
        return;
      }
      const data = res?.data;
      if (data) {
        const errCount = data.errors.length;
        toast.success(
          `${data.queued} scène(s) en file Kling` +
            (data.skipped ? ` · ${data.skipped} ignorée(s)` : '') +
            (errCount ? ` · ${errCount} échec(s)` : ''),
          { id: loading },
        );
        for (const e of data.errors) {
          toast.error(`${e.sceneId.slice(0, 8)}… : ${e.message}`);
        }
        router.refresh();
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Échec', { id: loading });
    } finally {
      setIsBulkAnimating(false);
    }
  };

<<<<<<< HEAD
  const [isAddingScene, setIsAddingScene] = useState(false);
  const addScene = () => {
    if (isAddingScene) return;
    setIsAddingScene(true);
    startTransition(async () => {
      try {
        const res = await appendSceneToEpisodeAction({ episodeId: episode.id });
        if (res?.serverError) {
          toast.error(res.serverError);
          return;
        }
        const newId = res?.data?.sceneId;
        if (newId) {
          toast.success('Scène ajoutée');
          router.push(`/projects/${projectId}/scenes/${newId}`);
        } else {
          router.refresh();
        }
      } finally {
        setIsAddingScene(false);
      }
    });
  };

  const bulkBusy = isBulkGenerating || isBulkAnimating;
=======
  const exportGrokPrompts = async () => {
    if (isExportingPrompts) return;
    setIsExportingPrompts(true);
    const loading = toast.loading('Export Grok en cours…');
    try {
      const res = await exportEpisodeGrokPromptsAction({
        episodeId: episode.id,
        projectId,
      });
      if (res?.serverError) {
        toast.error(res.serverError, { id: loading });
        return;
      }
      const data = res?.data;
      if (!data) {
        toast.error('Réponse vide pendant export Grok.', { id: loading });
        return;
      }
      const blob = new Blob([data.content], {
        type: 'text/markdown;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = data.filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success(
        `${data.exportedCount} prompt(s) exporté(s)` +
          (data.skippedCount ? ` · ${data.skippedCount} scène(s) sans log` : ''),
        { id: loading },
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Échec export Grok', {
        id: loading,
      });
    } finally {
      setIsExportingPrompts(false);
    }
  };

  const bulkBusy = isBulkGenerating || isBulkAnimating || isExportingPrompts;
>>>>>>> 7db9430 (Améliore le pipeline de génération de scènes : export scene)

  return (
    <Card>
      <CardHeader className="flex flex-row items-center gap-2 space-y-0 pb-3">
        <button
          type="button"
          onClick={onToggle}
          className="text-muted-foreground transition hover:text-foreground"
          aria-label={isOpen ? 'Plier' : 'Déplier'}
        >
          {isOpen ? (
            <ChevronDown className="size-4" />
          ) : (
            <ChevronRight className="size-4" />
          )}
        </button>

        <span className="rounded bg-primary/10 px-2 py-0.5 text-[10px] font-semibold uppercase tabular-nums text-primary">
          Ep. {episode.order}
        </span>

        {editing ? (
          <Input
            value={draftTitle}
            onChange={(e) => setDraftTitle(e.target.value)}
            onBlur={saveTitle}
            onKeyDown={(e) => {
              if (e.key === 'Enter') saveTitle();
              if (e.key === 'Escape') {
                setDraftTitle(episode.title);
                setEditing(false);
              }
            }}
            disabled={isPending}
            className="h-8 max-w-md text-sm"
            autoFocus
          />
        ) : (
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="group flex items-center gap-1.5 text-left"
          >
            <CardTitle className="text-base">{episode.title}</CardTitle>
            <Pencil className="size-3 opacity-0 transition group-hover:opacity-60" />
          </button>
        )}

        <span className="ml-auto text-xs text-muted-foreground">
          {episode.scenes.length} scène{episode.scenes.length > 1 ? 's' : ''}
        </span>

        {episode.scenes.length > 0 && (
          <>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={generateAllImages}
              disabled={bulkBusy}
              title="Phase 1 : générer les images-clés de toutes les scènes de l'épisode (2 variantes chacune)"
              className="h-8"
            >
              {isBulkGenerating ? (
                <Spinner className="mr-1 size-3.5" />
              ) : (
                <ImageIcon className="mr-1 size-3.5" />
              )}
              Tout générer
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={animateAll}
              disabled={bulkBusy}
              title="Phase 2 : animer toutes les scènes validées via Kling"
              className="h-8"
            >
              {isBulkAnimating ? (
                <Spinner className="mr-1 size-3.5" />
              ) : (
                <Play className="mr-1 size-3.5" />
              )}
              Tout animer
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={exportGrokPrompts}
              disabled={bulkBusy}
              title="Exporter les prompts réellement envoyés à Grok pour cet épisode"
              className="h-8"
            >
              {isExportingPrompts ? (
                <Spinner className="mr-1 size-3.5" />
              ) : (
                <Download className="mr-1 size-3.5" />
              )}
              Export Grok
            </Button>
          </>
        )}

        <Button
          type="button"
          size="icon"
          variant="ghost"
          onClick={remove}
          disabled={isPending}
          aria-label="Supprimer l'épisode"
        >
          <Trash2 className="size-4" />
        </Button>
      </CardHeader>

      {isOpen && (
        <CardContent className="space-y-2 pt-0">
          {episode.scenes.length === 0 ? (
            <p className="rounded-md border border-dashed border-muted-foreground/30 px-3 py-3 text-center text-xs text-muted-foreground">
              Aucune scène dans cet épisode. Continue l'histoire ou ajoute une
              scène vide.
            </p>
          ) : (
            episode.scenes.map((s) => (
              <SceneRow
                key={s.id}
                projectId={projectId}
                scene={s}
                onDeleted={() => router.refresh()}
              />
            ))
          )}
          <div className="flex justify-center pt-1">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={addScene}
              disabled={isAddingScene || isPending}
              className="h-8"
            >
              {isAddingScene ? (
                <Spinner className="mr-1 size-3.5" />
              ) : (
                <Plus className="mr-1 size-3.5" />
              )}
              Ajouter une scène
            </Button>
          </div>
        </CardContent>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Scene row — clickable card with inline delete (only when no shots yet)
// ---------------------------------------------------------------------------

function SceneRow({
  projectId,
  scene,
  onDeleted,
}: {
  projectId: string;
  scene: ProjectScene;
  onDeleted: () => void;
}) {
  const [isPending, startTransition] = useTransition();

  const remove = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const extra =
      scene.shotCount > 0
        ? `\n\nElle a ${scene.shotCount} prise(s) — celles-ci seront aussi supprimées.`
        : '';
    if (!confirm(`Supprimer la scène "${scene.title}" ?${extra}`)) return;
    startTransition(async () => {
      const res = await deleteSceneAction({ sceneId: scene.id });
      if (res?.serverError) {
        toast.error(res.serverError);
        return;
      }
      toast.success('Scène supprimée');
      onDeleted();
    });
  };

  return (
    <div className="relative">
      <Link
        href={`/projects/${projectId}/scenes/${scene.id}`}
        className={cn(
          'block rounded-md border bg-muted/10 p-3 transition',
          'hover:border-primary/40 hover:bg-muted/30',
        )}
      >
        <div className="flex items-center gap-2">
          <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold tabular-nums">
            Scène {scene.order}
          </span>
          <span className="truncate text-sm font-medium">{scene.title}</span>
          <span className="ml-auto text-[11px] text-muted-foreground">
            {scene.shotCount} prise{scene.shotCount > 1 ? 's' : ''}
          </span>
          <span className="w-7" aria-hidden />
        </div>
        <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
          {scene.script || 'Aucun script.'}
        </p>
      </Link>
      <Button
        type="button"
        size="icon"
        variant="ghost"
        onClick={remove}
        disabled={isPending}
        aria-label="Supprimer la scène"
        title="Supprimer la scène"
        className="absolute right-2 top-2 size-7"
      >
        {isPending ? (
          <Spinner className="size-3.5" />
        ) : (
          <Trash2 className="size-3.5" />
        )}
      </Button>
    </div>
  );
}
