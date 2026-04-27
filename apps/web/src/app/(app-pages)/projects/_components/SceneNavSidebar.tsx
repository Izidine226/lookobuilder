'use client';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { moveSceneAction } from '@/data/user/scenes';
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  FilmIcon,
  ImageIcon,
  PanelLeftClose,
  PanelLeftOpen,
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

  if (scenes.length === 0) return null;

  return (
    <aside
      className={cn(
        'sticky top-4 hidden self-start rounded-md border bg-muted/10 transition-[width] md:block',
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
        {scenes.map((s, idx) => {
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
                      unoptimized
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
                  </div>
                )}

                {!collapsed && active && (
                  <CheckCircle2 className="size-3.5 shrink-0 text-primary" />
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </aside>
  );
}
