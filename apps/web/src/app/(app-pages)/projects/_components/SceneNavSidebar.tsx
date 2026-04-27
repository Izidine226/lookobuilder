'use client';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { CheckCircle2, FilmIcon, ImageIcon, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { useState } from 'react';
import type { EpisodeSceneRef } from '@/data/user/scenes';

interface SceneNavSidebarProps {
  projectId: string;
  episodeTitle: string;
  scenes: EpisodeSceneRef[];
  /** ID of the scene currently displayed in the editor — highlighted. */
  activeSceneId: string;
}

/**
 * Vertical "film reel" of the current episode's scenes. Click any tile to
 * jump straight to that scene without going through the project hub. The
 * tile shows the validated keyframe when present, otherwise a placeholder
 * with the scene number — so the user navigates by visual recognition.
 *
 * Collapsible to a thin rail (~52 px) so the rest of the editor stays
 * spacious on smaller screens. State is component-local for now; we could
 * persist it later via localStorage if the user keeps re-collapsing.
 */
export function SceneNavSidebar({
  projectId,
  episodeTitle,
  scenes,
  activeSceneId,
}: SceneNavSidebarProps) {
  const [collapsed, setCollapsed] = useState(false);

  if (scenes.length === 0) return null;

  return (
    <aside
      className={cn(
        'sticky top-4 hidden self-start rounded-md border bg-muted/10 transition-[width] md:block',
        collapsed ? 'w-[56px]' : 'w-[200px]',
      )}
    >
      <div className="flex items-center gap-1 border-b px-2 py-2">
        {!collapsed && (
          <div className="min-w-0 flex-1">
            <p className="truncate text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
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

      <ul className="space-y-1.5 p-2">
        {scenes.map((s) => {
          const active = s.id === activeSceneId;
          return (
            <li key={s.id}>
              <Link
                href={`/projects/${projectId}/scenes/${s.id}`}
                className={cn(
                  'group flex flex-col gap-1 rounded-md border p-1 transition',
                  active
                    ? 'border-primary bg-primary/10 ring-1 ring-primary/30'
                    : 'border-transparent hover:border-muted-foreground/30 hover:bg-muted/30',
                )}
                title={`Scène ${s.order} — ${s.title}`}
              >
                <div className="relative aspect-[9/16] overflow-hidden rounded bg-muted">
                  {s.imageUrl ? (
                    <Image
                      src={s.imageUrl}
                      alt={s.title}
                      fill
                      sizes={collapsed ? '40px' : '180px'}
                      className="object-cover"
                      unoptimized
                    />
                  ) : (
                    <div className="flex h-full w-full flex-col items-center justify-center gap-1 text-muted-foreground">
                      <ImageIcon className="size-3" />
                      {!collapsed && (
                        <span className="text-[9px]">Pas d'image</span>
                      )}
                    </div>
                  )}
                  <span className="absolute left-1 top-1 rounded bg-black/70 px-1 py-0.5 text-[9px] font-bold tabular-nums text-white">
                    {s.order}
                  </span>
                  {s.hasVideo && (
                    <span
                      className="absolute right-1 top-1 inline-flex size-3.5 items-center justify-center rounded-full bg-primary text-primary-foreground"
                      title="Vidéo générée"
                    >
                      <FilmIcon className="size-2" />
                    </span>
                  )}
                  {active && (
                    <span className="absolute bottom-1 right-1 inline-flex size-3.5 items-center justify-center rounded-full bg-primary text-primary-foreground">
                      <CheckCircle2 className="size-2.5" />
                    </span>
                  )}
                </div>
                {!collapsed && (
                  <p
                    className={cn(
                      'truncate text-[10px]',
                      active ? 'font-medium' : 'text-muted-foreground',
                    )}
                  >
                    {s.title}
                  </p>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </aside>
  );
}
