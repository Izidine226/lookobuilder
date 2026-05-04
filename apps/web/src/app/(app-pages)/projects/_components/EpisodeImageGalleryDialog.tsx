'use client';

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import {
  listEpisodeImagesAction,
  type EpisodeImageEntry,
} from '@/data/user/scenes';
import { cn } from '@/lib/utils';
import { Check, Image as ImageIcon } from 'lucide-react';
import Image from 'next/image';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';

interface EpisodeImageGalleryDialogProps {
  /** Source scene — used to resolve the episode and exclude itself. */
  sceneId: string;
  /** Which target frame the picked URL will be assigned to. Used as the
   *  default filter so the user sees comparable shots first. */
  targetFrame: 'start' | 'end';
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Receives the picked URL — caller is responsible for persisting it via
   *  importSceneImageAction (so the variant gets appended + selected). */
  onPick: (url: string) => void | Promise<void>;
}

/**
 * Modal that lists every start/end image of every scene in the same episode,
 * grouped by scene, so the user can reuse one as the start or end frame of
 * the current scene.
 *
 * SOLID:
 *   - SRP : pick + display only. Persistence stays in the parent (uses the
 *     existing importSceneImageAction).
 *   - OCP : new sources can be plugged via additional fetcher actions
 *     without touching the rendering loop (group-by-scene works for any
 *     EpisodeImageEntry-shaped feed).
 */
export function EpisodeImageGalleryDialog({
  sceneId,
  targetFrame,
  open,
  onOpenChange,
  onPick,
}: EpisodeImageGalleryDialogProps) {
  type GalleryFilter =
    | 'all'
    | 'start'
    | 'end'
    | 'selected'
    | 'character'
    | 'location';

  const [entries, setEntries] = useState<EpisodeImageEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState<GalleryFilter>(targetFrame);
  const [picking, setPicking] = useState<string | null>(null);
  // Render images in pages of 60 — avoids mounting hundreds of <Image> nodes
  // (and their network probes) when the dialog opens on a long episode.
  const PAGE_SIZE = 60;
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  // Reload when the dialog opens. Cheap (one query) and ensures freshness.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    (async () => {
      try {
        const res = await listEpisodeImagesAction({ sceneId });
        if (cancelled) return;
        setEntries(res?.data ?? []);
      } catch (err) {
        if (!cancelled) {
          toast.error(
            err instanceof Error ? err.message : 'Chargement de la galerie échoué',
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, sceneId]);

  // Reset pagination whenever the source set or filter changes — otherwise
  // an "all → start" filter switch could leave a pile of hidden tiles.
  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [filter, entries]);

  const filtered = useMemo(() => {
    switch (filter) {
      case 'all':
        return entries;
      case 'selected':
        return entries.filter((e) => e.origin === 'scene' && e.isSelected);
      case 'start':
      case 'end':
        return entries.filter((e) => e.origin === 'scene' && e.frame === filter);
      case 'character':
        return entries.filter((e) => e.origin === 'character');
      case 'location':
        return entries.filter((e) => e.origin === 'location');
      default:
        return entries;
    }
  }, [entries, filter]);

  // Group by source: scenes are grouped by sceneId (chronological order),
  // catalog items collapse into one Personnages and one Lieux section.
  const groups = useMemo(() => {
    type GroupKey = string;
    type Group = {
      key: GroupKey;
      title: string;
      sortOrder: number; // smaller = first
      items: EpisodeImageEntry[];
    };
    const map = new Map<GroupKey, Group>();
    for (const e of filtered.slice(0, visibleCount)) {
      let key: GroupKey;
      let title: string;
      let sortOrder: number;
      if (e.origin === 'character') {
        key = '__characters__';
        title = 'Personnages (catalogue)';
        sortOrder = 1_000_000; // catalog after every scene
      } else if (e.origin === 'location') {
        key = '__locations__';
        title = 'Lieux (catalogue)';
        sortOrder = 1_000_001;
      } else {
        key = e.sceneId ?? 'unknown';
        title = `Scène ${e.sceneIndex ?? '?'} — ${e.sceneTitle ?? ''}`;
        sortOrder = e.sceneIndex ?? 0;
      }
      const g = map.get(key);
      if (g) g.items.push(e);
      else map.set(key, { key, title, sortOrder, items: [e] });
    }
    return Array.from(map.values()).sort((a, b) => a.sortOrder - b.sortOrder);
  }, [filtered, visibleCount]);

  const onClick = async (url: string) => {
    setPicking(url);
    try {
      await onPick(url);
      onOpenChange(false);
    } finally {
      setPicking(null);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-hidden p-0 sm:max-w-3xl">
        <DialogHeader className="px-6 pt-6">
          <DialogTitle className="flex items-center gap-2 text-base">
            <ImageIcon className="size-4 text-primary" />
            Choisir parmi les images de l'épisode
          </DialogTitle>
          <DialogDescription>
            Réutilise une image de départ ou d'arrivée d'une autre scène —
            utile pour garder une continuité visuelle exacte entre cuts.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-center gap-2 border-b bg-muted/20 px-6 py-2">
          <FilterChip active={filter === 'all'} onClick={() => setFilter('all')}>
            Tout
          </FilterChip>
          <FilterChip active={filter === 'start'} onClick={() => setFilter('start')}>
            Départs
          </FilterChip>
          <FilterChip active={filter === 'end'} onClick={() => setFilter('end')}>
            Arrivées
          </FilterChip>
          <FilterChip
            active={filter === 'selected'}
            onClick={() => setFilter('selected')}
          >
            Sélectionnées
          </FilterChip>
          <span className="mx-1 h-3 w-px bg-border" aria-hidden />
          <FilterChip
            active={filter === 'character'}
            onClick={() => setFilter('character')}
          >
            Personnages
          </FilterChip>
          <FilterChip
            active={filter === 'location'}
            onClick={() => setFilter('location')}
          >
            Lieux
          </FilterChip>
          <span className="ml-auto text-[11px] text-muted-foreground">
            {filtered.length} image{filtered.length > 1 ? 's' : ''}
          </span>
        </div>

        <div className="max-h-[60vh] overflow-y-auto px-6 py-4">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
              <Spinner className="size-4" /> Chargement…
            </div>
          ) : groups.length === 0 ? (
            <p className="rounded-md border border-dashed bg-muted/10 px-3 py-6 text-center text-xs text-muted-foreground">
              Aucune image disponible dans les autres scènes de cet épisode.
              Génère ou importe une image quelque part avant de revenir ici.
            </p>
          ) : (
            <div className="space-y-5">
              {groups.map((g) => (
                <section key={g.key} className="space-y-2">
                  <h3 className="text-xs font-medium text-muted-foreground">
                    {g.title}
                  </h3>
                  <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-5">
                    {g.items.map((e) => {
                      const isPicking = picking === e.url;
                      // Catalog (character / location) cards swap the
                      // Départ/Arrivée badge for an origin badge and use a
                      // square aspect ratio (most catalog photos are
                      // portrait-ish but not 9:16). Scene frames keep 9:16.
                      const isCatalog =
                        e.origin === 'character' || e.origin === 'location';
                      const badgeLabel =
                        e.origin === 'character'
                          ? 'Perso'
                          : e.origin === 'location'
                            ? 'Lieu'
                            : e.frame === 'start'
                              ? 'Départ'
                              : 'Arrivée';
                      const badgeColor =
                        e.origin === 'character'
                          ? 'bg-emerald-500/80'
                          : e.origin === 'location'
                            ? 'bg-amber-500/80'
                            : e.frame === 'start'
                              ? 'bg-blue-500/80'
                              : 'bg-purple-500/80';
                      const altLabel = isCatalog
                        ? `${e.catalogName ?? badgeLabel}`
                        : `${e.frame} — scène ${e.sceneIndex ?? '?'}`;
                      return (
                        <button
                          key={`${e.origin}-${e.sceneId ?? e.catalogId ?? ''}-${e.frame ?? ''}-${e.url.slice(0, 32)}`}
                          type="button"
                          onClick={() => onClick(e.url)}
                          disabled={picking !== null}
                          className={cn(
                            'group relative overflow-hidden rounded-md border-2 bg-muted transition',
                            isCatalog ? 'aspect-square' : 'aspect-[9/16]',
                            e.isSelected
                              ? 'border-primary/60'
                              : 'border-transparent hover:border-muted-foreground/40',
                            picking !== null && !isPicking && 'opacity-50',
                          )}
                          title={
                            isCatalog
                              ? `Utiliser ${e.catalogName ?? 'cette référence'} comme image ${
                                  targetFrame === 'start' ? 'de départ' : "d'arrivée"
                                } / référence`
                              : `Réutiliser comme image ${
                                  targetFrame === 'start' ? 'de départ' : "d'arrivée"
                                }`
                          }
                        >
                          <Image
                            src={e.url}
                            alt={altLabel}
                            fill
                            sizes="(max-width: 640px) 33vw, 200px"
                            className="object-cover"
                            unoptimized
                            loading="lazy"
                          />
                          <span
                            className={cn(
                              'absolute left-1 top-1 rounded px-1 text-[9px] uppercase tracking-wide text-white',
                              badgeColor,
                            )}
                          >
                            {badgeLabel}
                          </span>
                          {isCatalog && e.catalogName && (
                            <span className="absolute inset-x-0 bottom-0 truncate bg-background/80 px-1 py-0.5 text-[10px] backdrop-blur">
                              @{e.catalogName}
                            </span>
                          )}
                          {e.isSelected && (
                            <span className="absolute right-1 top-1 inline-flex size-5 items-center justify-center rounded-full bg-primary text-primary-foreground shadow">
                              <Check className="size-3" />
                            </span>
                          )}
                          {isPicking && (
                            <span className="absolute inset-0 flex items-center justify-center bg-background/70">
                              <Spinner className="size-4" />
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </section>
              ))}
              {visibleCount < filtered.length && (
                <div className="flex justify-center pt-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setVisibleCount((n) => n + PAGE_SIZE)}
                  >
                    Voir plus ({filtered.length - visibleCount} restantes)
                  </Button>
                </div>
              )}
            </div>
          )}
        </div>

        <DialogFooter className="border-t bg-muted/20 px-6 py-3">
          <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>
            Annuler
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function FilterChip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'rounded-full border px-2.5 py-0.5 text-[11px] transition',
        active
          ? 'border-primary bg-primary text-primary-foreground'
          : 'border-border bg-background text-muted-foreground hover:bg-muted',
      )}
    >
      {children}
    </button>
  );
}
