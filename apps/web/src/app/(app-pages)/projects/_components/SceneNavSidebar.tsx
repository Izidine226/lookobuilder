'use client';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import {
  deleteSceneAction,
  insertSceneAfterAction,
  moveSceneAction,
} from '@/data/user/scenes';
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  FilmIcon,
  ImageIcon,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Trash2,
} from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { toast } from 'sonner';
import type { EpisodeSceneRef } from '@/data/user/scenes';

interface SceneNavSidebarProps {
  projectId: string;
  episodeTitle: string;
  scenes: EpisodeSceneRef[];
  /** ID of the scene currently displayed in the editor — highlighted. */
  activeSceneId: string;
}

/**
 * Vertical "film reel" of the current episode's scenes — info-dense.
 *
 * Each tile is a HORIZONTAL card: small 9:16 thumbnail (48 × 84 px) on
 * the left + title / status to its right. This packs ~8 scenes per
 * viewport on a typical laptop screen, vs ~2 with the previous full-
 * width portraits.
 *
 * Collapsed mode = just the thumbnail strip, no titles, ~64 px wide.
 */
export function SceneNavSidebar({
  projectId,
  episodeTitle,
  scenes,
  activeSceneId,
}: SceneNavSidebarProps) {
  const [collapsed, setCollapsed] = useState(false);
  const router = useRouter();
  const [pendingId, startTransition] = useTransition();
  const [movingId, setMovingId] = useState<string | null>(null);

  // Pagination / Windowing
  const activeIndex = scenes.findIndex((s) => s.id === activeSceneId);
  const [expandUp, setExpandUp] = useState(0);
  const [expandDown, setExpandDown] = useState(0);

  const baseStart = Math.max(0, activeIndex - 10);
  const baseEnd = Math.min(scenes.length, activeIndex + 10);

  const startIdx = Math.max(0, baseStart - expandUp);
  const endIdx = Math.min(scenes.length, baseEnd + expandDown);

  const visibleScenes = scenes.slice(startIdx, endIdx);
  const hasMoreTop = startIdx > 0;
  const hasMoreBottom = endIdx < scenes.length;

  const move = (sceneId: string, direction: 'up' | 'down') => {
    setMovingId(sceneId);
    startTransition(async () => {
      const res = await moveSceneAction({ sceneId, direction });
      if (res?.serverError) {
        toast.error(res.serverError);
      } else if (res?.data?.moved === false) {
        toast.message('Déjà au bout');
      }
      setMovingId(null);
      router.refresh();
    });
  };

  const [deletingId, setDeletingId] = useState<string | null>(null);
  const remove = (sceneId: string, title: string) => {
    if (deletingId) return;
    if (
      !confirm(
        `Supprimer la scène « ${title} » ?\n\nCette action est définitive : l'image, la vidéo et le dialogue de cette scène seront perdus. Les autres scènes de l'épisode sont décalées pour combler le trou.`,
      )
    ) {
      return;
    }
    setDeletingId(sceneId);
    startTransition(async () => {
      try {
        const res = await deleteSceneAction({ sceneId });
        if (res?.serverError) {
          toast.error(res.serverError);
          return;
        }
        const next = res?.data?.redirectTo;
        toast.success('Scène supprimée');
        if (next) {
          router.push(`/projects/${projectId}/scenes/${next}`);
        } else {
          // Episode is now empty — bounce to the project home.
          router.push(`/projects/${projectId}`);
        }
      } finally {
        setDeletingId(null);
      }
    });
  };

  const [insertingAfterId, setInsertingAfterId] = useState<string | null>(null);
  const insertAfter = (afterSceneId: string) => {
    if (insertingAfterId) return;
    setInsertingAfterId(afterSceneId);
    startTransition(async () => {
      try {
        const res = await insertSceneAfterAction({ afterSceneId });
        if (res?.serverError) {
          toast.error(res.serverError);
          return;
        }
        const newId = res?.data?.sceneId;
        if (newId) {
          toast.success('Scène insérée');
          router.push(`/projects/${projectId}/scenes/${newId}`);
        } else {
          router.refresh();
        }
      } finally {
        setInsertingAfterId(null);
      }
    });
  };

  if (scenes.length === 0) return null;

  return (
    <aside
      className={cn(
        'sticky top-4 block self-start rounded-md border bg-muted/10 transition-[width]',
        collapsed ? 'w-[52px]' : 'w-[220px]',
      )}
    >
      <div className="flex items-center gap-1 border-b px-2 py-2">
        {!collapsed && (
          <div className="min-w-0 flex-1">
            <p className="truncate text-[9px] font-semibold uppercase tracking-wide text-muted-foreground">
              Épisode
            </p>
            <p className="truncate text-xs font-medium">{episodeTitle}</p>
          </div>
        )}
        <Button
          type="button"
          size="icon"
          variant="ghost"
          onClick={() => setCollapsed((v) => !v)}
          className="size-7 shrink-0"
          aria-label={collapsed ? 'Déplier' : 'Replier'}
          title={collapsed ? 'Déplier les scènes' : 'Replier les scènes'}
        >
          {collapsed ? (
            <PanelLeftOpen className="size-3.5" />
          ) : (
            <PanelLeftClose className="size-3.5" />
          )}
        </Button>
      </div>

      <ul className={cn('space-y-1', collapsed ? 'p-1' : 'p-1.5')}>
        {hasMoreTop && !collapsed && (
          <li>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="w-full h-7 text-[10px] text-muted-foreground"
              onClick={() => setExpandUp((v) => v + 20)}
            >
              <ArrowUp className="size-3 mr-1" />
              Voir les {startIdx} scènes précédentes
            </Button>
          </li>
        )}
        {visibleScenes.map((s, visibleIdx) => {
          const idx = startIdx + visibleIdx;
          const active = s.id === activeSceneId;
          const isFirst = idx === 0;
          const isLast = idx === scenes.length - 1;
          const isPending = movingId === s.id && pendingId;
          return (
            <li key={s.id}>
              <Link
                href={`/projects/${projectId}/scenes/${s.id}`}
                className={cn(
                  'group flex items-center rounded-md border transition',
                  collapsed ? 'p-0.5 justify-center' : 'gap-2 p-1',
                  active
                    ? 'border-primary bg-primary/10 ring-1 ring-primary/30'
                    : 'border-transparent hover:border-muted-foreground/30 hover:bg-muted/30',
                )}
                title={`Scène ${s.order} — ${s.title}`}
                prefetch={true}
              >
                {/* Compact 9:16 thumbnail. Small enough that 8+ tiles
                    fit on a typical laptop without scrolling. */}
                <div
                  className={cn(
                    'relative shrink-0 overflow-hidden rounded bg-muted',
                    collapsed ? 'h-[68px] w-[40px]' : 'h-[68px] w-[40px]',
                  )}
                >
                  {s.imageUrl ? (
                    <Image
                      src={s.imageUrl}
                      alt={s.title}
                      fill
                      sizes="48px"
                      className="object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-muted-foreground">
                      <ImageIcon className="size-3" />
                    </div>
                  )}
                  <span className="absolute left-0.5 top-0.5 rounded bg-black/75 px-1 text-[8px] font-bold tabular-nums text-white">
                    {s.order}
                  </span>
                  {s.hasVideo && (
                    <span
                      className="absolute bottom-0.5 right-0.5 inline-flex size-3 items-center justify-center rounded-full bg-primary text-primary-foreground"
                      title="Vidéo générée"
                    >
                      <FilmIcon className="size-1.5" />
                    </span>
                  )}
                </div>

                {!collapsed && (
                  <div className="min-w-0 flex-1">
                    <p
                      className={cn(
                        'truncate text-[11px] leading-tight',
                        active ? 'font-medium' : 'text-muted-foreground',
                      )}
                    >
                      {s.title}
                    </p>
                    <div className="mt-0.5 flex items-center gap-1 text-[9px] text-muted-foreground">
                      {s.imageUrl ? (
                        <span className="rounded bg-muted px-1">img ✓</span>
                      ) : (
                        <span className="rounded bg-muted px-1 opacity-60">
                          img —
                        </span>
                      )}
                      {s.hasVideo && (
                        <span className="rounded bg-primary/20 px-1 text-primary">
                          vidéo ✓
                        </span>
                      )}
                    </div>
                  </div>
                )}

                {!collapsed && (
                  <div className="flex shrink-0 flex-col gap-0.5">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        if (!isFirst) move(s.id, 'up');
                      }}
                      disabled={isFirst || isPending}
                      title="Monter"
                      className={cn(
                        'flex size-4 items-center justify-center rounded text-muted-foreground transition',
                        isFirst
                          ? 'opacity-30'
                          : 'hover:bg-background hover:text-foreground',
                      )}
                    >
                      <ArrowUp className="size-3" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        if (!isLast) move(s.id, 'down');
                      }}
                      disabled={isLast || isPending}
                      title="Descendre"
                      className={cn(
                        'flex size-4 items-center justify-center rounded text-muted-foreground transition',
                        isLast
                          ? 'opacity-30'
                          : 'hover:bg-background hover:text-foreground',
                      )}
                    >
                      <ArrowDown className="size-3" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        remove(s.id, s.title);
                      }}
                      disabled={Boolean(deletingId)}
                      title="Supprimer cette scène"
                      className={cn(
                        'flex size-4 items-center justify-center rounded text-muted-foreground/70 transition',
                        deletingId === s.id
                          ? 'text-destructive'
                          : 'hover:bg-destructive/10 hover:text-destructive',
                        deletingId && deletingId !== s.id && 'opacity-30',
                      )}
                    >
                      <Trash2 className="size-3" />
                    </button>
                  </div>
                )}

                {!collapsed && active && (
                  <CheckCircle2 className="size-3.5 shrink-0 text-primary" />
                )}
              </Link>
              {/* Insert-here handle. Visible at all positions including
                  after the last scene — gives the user one consistent
                  affordance for "ajouter une scène ici". */}
              {!collapsed && (
                <InsertHandle
                  pending={insertingAfterId === s.id && pendingId}
                  disabled={Boolean(insertingAfterId)}
                  onClick={() => insertAfter(s.id)}
                />
              )}
            </li>
          );
        })}
        {hasMoreBottom && !collapsed && (
          <li>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="w-full h-7 text-[10px] text-muted-foreground"
              onClick={() => setExpandDown((v) => v + 20)}
            >
              <ArrowDown className="size-3 mr-1" />
              Voir les {scenes.length - endIdx} scènes suivantes
            </Button>
          </li>
        )}
      </ul>
    </aside>
  );
}

/**
 * Slim "+ insérer une scène" affordance shown between scene tiles. It's
 * intentionally low-contrast so the eye flows over the existing scenes
 * first; hover reveals it. Click creates a scene in the slot directly
 * after the source and navigates to it.
 */
function InsertHandle({
  pending,
  disabled,
  onClick,
}: {
  pending: boolean;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title="Insérer une nouvelle scène ici"
      className={cn(
        'group/insert mx-auto my-1 flex h-4 w-full items-center justify-center gap-1 rounded text-[9px] uppercase tracking-wide text-muted-foreground/0 transition',
        disabled
          ? 'cursor-not-allowed'
          : 'hover:bg-primary/10 hover:text-primary hover:text-muted-foreground',
        pending && 'text-primary',
      )}
    >
      <span
        aria-hidden
        className={cn(
          'h-px flex-1 transition',
          pending
            ? 'bg-primary'
            : 'bg-border group-hover/insert:bg-primary/60',
        )}
      />
      <span className="inline-flex items-center gap-0.5 rounded-full border border-dashed bg-background px-1.5 py-px text-[9px] opacity-60 transition group-hover/insert:opacity-100">
        <Plus className="size-2.5" />
        Insérer
      </span>
      <span
        aria-hidden
        className={cn(
          'h-px flex-1 transition',
          pending
            ? 'bg-primary'
            : 'bg-border group-hover/insert:bg-primary/60',
        )}
      />
    </button>
  );
}
