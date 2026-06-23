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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  listEpisodeImagesAction,
  listSceneImageVariantsAction,
  type EpisodeGalleryMeta,
  type EpisodeImageEntry,
  type EpisodeImageFilter,
  type EpisodeSceneMeta,
} from '@/data/user/scenes';
import { cn } from '@/lib/utils';
import { Check, Image as ImageIcon } from 'lucide-react';
import Image from 'next/image';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';

interface EpisodeImageGalleryDialogProps {
  sceneId: string;
  targetFrame: 'start' | 'end';
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPick: (url: string) => void | Promise<void>;
}

const SCENES_PAGE_SIZE = 15;

type VariantFilter = 'all' | 'start' | 'end' | 'selected';

function toVariantFilter(filter: EpisodeImageFilter): VariantFilter | null {
  if (filter === 'character' || filter === 'location') return null;
  if (filter === 'selected') return null;
  return filter;
}

function mergeVariantEntries(
  base: EpisodeImageEntry[],
  variantsByScene: Map<string, EpisodeImageEntry[]>,
): EpisodeImageEntry[] {
  const seen = new Set(base.map((e) => e.url));
  const merged = [...base];
  for (const variants of variantsByScene.values()) {
    for (const v of variants) {
      if (seen.has(v.url)) continue;
      seen.add(v.url);
      merged.push(v);
    }
  }
  return merged;
}

export function EpisodeImageGalleryDialog({
  sceneId,
  targetFrame,
  open,
  onOpenChange,
  onPick,
}: EpisodeImageGalleryDialogProps) {
  const [entries, setEntries] = useState<EpisodeImageEntry[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [page, setPage] = useState(0);
  const [totalSceneCount, setTotalSceneCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [filter, setFilter] = useState<EpisodeImageFilter>(targetFrame);
  /** null = épisode courant (défaut serveur). 'all' = toute la série. uuid = épisode précis. */
  const [filterEpisodeId, setFilterEpisodeId] = useState<'all' | string | null>(
    null,
  );
  const [allEpisodes, setAllEpisodes] = useState<EpisodeGalleryMeta[]>([]);
  const [sourceEpisodeId, setSourceEpisodeId] = useState('');
  const [filterSceneId, setFilterSceneId] = useState<string | null>(null);
  const [knownScenes, setKnownScenes] = useState<EpisodeSceneMeta[]>([]);
  const [variantsByScene, setVariantsByScene] = useState<
    Map<string, EpisodeImageEntry[]>
  >(new Map());
  const [variantsLoading, setVariantsLoading] = useState<Set<string>>(
    () => new Set(),
  );
  const variantsLoadedRef = useRef<Set<string>>(new Set());
  const variantsLoadingRef = useRef<Set<string>>(new Set());
  const skipFilterFetchRef = useRef(false);
  const [picking, setPicking] = useState<string | null>(null);

  const resetVariantState = useCallback(() => {
    variantsLoadedRef.current = new Set();
    variantsLoadingRef.current = new Set();
    setVariantsByScene(new Map());
    setVariantsLoading(new Set());
  }, []);

  const fetchPage = useCallback(
    async (
      pageIndex: number,
      activeFilter: EpisodeImageFilter,
      activeEpisodeId: 'all' | string | null,
      activeSceneId: string | null,
      append: boolean,
    ) => {
      const res = await listEpisodeImagesAction({
        sceneId,
        page: pageIndex,
        pageSize: SCENES_PAGE_SIZE,
        filter: activeFilter,
        filterSceneId: activeSceneId ?? undefined,
        filterEpisodeId:
          activeEpisodeId === null ? undefined : activeEpisodeId,
      });
      if (!res) throw new Error('Aucune réponse du serveur');
      if (res.serverError) throw new Error(res.serverError);
      const data = res.data;
      if (!data) throw new Error('Chargement de la galerie échoué');

      setEntries(append ? (prev) => [...prev, ...data.items] : data.items);
      setHasMore(data.hasMore);
      setPage(pageIndex);
      setTotalSceneCount(data.totalSceneCount);
      if (data.allEpisodes.length > 0) setAllEpisodes(data.allEpisodes);
      if (data.sourceEpisodeId) setSourceEpisodeId(data.sourceEpisodeId);
      if (data.pageScenes.length > 0) {
        setKnownScenes((prev) => {
          const map = new Map(prev.map((s) => [s.sceneId, s]));
          for (const s of data.pageScenes) map.set(s.sceneId, s);
          return Array.from(map.values()).sort(
            (a, b) =>
              a.episodeIndex * 100_000 +
              a.sceneIndex -
              (b.episodeIndex * 100_000 + b.sceneIndex),
          );
        });
      }
    },
    [sceneId],
  );

  const loadSceneVariants = useCallback(
    async (targetSceneId: string) => {
      const variantFilter = toVariantFilter(filter);
      if (!variantFilter) return;
      if (
        variantsLoadedRef.current.has(targetSceneId) ||
        variantsLoadingRef.current.has(targetSceneId)
      ) {
        return;
      }

      variantsLoadingRef.current.add(targetSceneId);
      setVariantsLoading(new Set(variantsLoadingRef.current));
      try {
        const res = await listSceneImageVariantsAction({
          sourceSceneId: sceneId,
          targetSceneId,
          filter: variantFilter,
        });
        if (!res) throw new Error('Aucune réponse du serveur');
        if (res.serverError) throw new Error(res.serverError);
        const data = res.data;
        if (!data) throw new Error('Chargement des variantes échoué');
        setVariantsByScene((prev) => {
          const next = new Map(prev);
          next.set(targetSceneId, data);
          return next;
        });
        variantsLoadedRef.current.add(targetSceneId);
      } catch (err) {
        toast.error(
          err instanceof Error ? err.message : 'Chargement des variantes échoué',
        );
      } finally {
        variantsLoadingRef.current.delete(targetSceneId);
        setVariantsLoading(new Set(variantsLoadingRef.current));
      }
    },
    [sceneId, filter],
  );

  useEffect(() => {
    if (!open) return;
    skipFilterFetchRef.current = true;
    setFilterEpisodeId(null);
    setFilterSceneId(null);
    setKnownScenes([]);
    resetVariantState();
    let cancelled = false;
    setLoading(true);
    (async () => {
      try {
        await fetchPage(0, filter, null, null, false);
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
  }, [open, sceneId, fetchPage, resetVariantState]);

  useEffect(() => {
    if (!open) return;
    if (skipFilterFetchRef.current) {
      skipFilterFetchRef.current = false;
      return;
    }
    let cancelled = false;
    setLoading(true);
    (async () => {
      try {
        await fetchPage(0, filter, filterEpisodeId, filterSceneId, false);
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
  }, [filter, filterSceneId, filterEpisodeId, fetchPage, open]);

  useEffect(() => {
    if (!open || !filterSceneId) return;
    if (!toVariantFilter(filter)) return;
    void loadSceneVariants(filterSceneId);
  }, [open, filterSceneId, filter, loadSceneVariants]);

  const changeFilter = (f: EpisodeImageFilter) => {
    setFilter(f);
    setFilterSceneId(null);
    setKnownScenes([]);
    resetVariantState();
  };

  const changeEpisode = (episodeId: 'all' | string) => {
    setFilterEpisodeId(episodeId);
    setFilterSceneId(null);
    setKnownScenes([]);
    resetVariantState();
  };

  const loadMore = async () => {
    setLoadingMore(true);
    try {
      await fetchPage(page + 1, filter, filterEpisodeId, filterSceneId, true);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : 'Chargement de la galerie échoué',
      );
    } finally {
      setLoadingMore(false);
    }
  };

  const displayEntries = useMemo(
    () => mergeVariantEntries(entries, variantsByScene),
    [entries, variantsByScene],
  );

  const multipleEpisodes = filterEpisodeId === 'all';

  const activeEpisodeId = filterEpisodeId ?? sourceEpisodeId;

  const scenesForSelect = useMemo(() => {
    if (filterEpisodeId === 'all') return knownScenes;
    if (!activeEpisodeId) return knownScenes;
    return knownScenes.filter((s) => s.episodeId === activeEpisodeId);
  }, [knownScenes, filterEpisodeId, activeEpisodeId]);

  const groups = useMemo(() => {
    type Group = {
      key: string;
      title: string;
      sortOrder: number;
      items: EpisodeImageEntry[];
      sceneId: string | null;
    };
    const map = new Map<string, Group>();
    for (const e of displayEntries) {
      let key: string;
      let title: string;
      let sortOrder: number;
      let groupSceneId: string | null = null;
      if (e.origin === 'character') {
        key = '__characters__';
        title = 'Personnages (catalogue)';
        sortOrder = 1_000_000;
      } else if (e.origin === 'location') {
        key = '__locations__';
        title = 'Lieux (catalogue)';
        sortOrder = 1_000_001;
      } else {
        key = e.sceneId ?? 'unknown';
        groupSceneId = e.sceneId ?? null;
        const sceneLabel = `Scène ${e.sceneIndex ?? '?'} — ${e.sceneTitle ?? ''}`;
        title = multipleEpisodes
          ? `${e.episodeTitle ?? 'Épisode'} · ${sceneLabel}`
          : sceneLabel;
        sortOrder = (e.episodeIndex ?? 0) * 100_000 + (e.sceneIndex ?? 0);
      }
      const g = map.get(key);
      if (g) g.items.push(e);
      else
        map.set(key, {
          key,
          title,
          sortOrder,
          items: [e],
          sceneId: groupSceneId,
        });
    }
    return Array.from(map.values()).sort((a, b) => a.sortOrder - b.sortOrder);
  }, [displayEntries, multipleEpisodes]);

  const onClick = async (url: string) => {
    setPicking(url);
    try {
      await onPick(url);
      onOpenChange(false);
    } finally {
      setPicking(null);
    }
  };

  const lazyVariants = toVariantFilter(filter) !== null;

  const episodeSelectValue = filterEpisodeId ?? sourceEpisodeId ?? 'all';

  const sceneSelectLabel = (s: EpisodeSceneMeta) => {
    const prefix = multipleEpisodes
      ? `${s.episodeTitle} · S${s.sceneIndex}`
      : `S${s.sceneIndex}`;
    const title = s.sceneTitle ? ` — ${s.sceneTitle}` : '';
    return `${prefix}${title}`;
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[85vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-3xl">
        <DialogHeader className="shrink-0 px-6 pt-6">
          <DialogTitle className="flex items-center gap-2 text-base">
            <ImageIcon className="size-4 text-primary" />
            Choisir parmi les images du projet
          </DialogTitle>
          <DialogDescription>
            Images sélectionnées chargées immédiatement — les variantes de chaque
            scène se chargent au fur et à mesure du scroll.
          </DialogDescription>
        </DialogHeader>

        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-muted/20 px-6 py-2">
          <FilterChip active={filter === 'all'} onClick={() => changeFilter('all')}>
            Tout
          </FilterChip>
          <FilterChip active={filter === 'start'} onClick={() => changeFilter('start')}>
            Départs
          </FilterChip>
          <FilterChip active={filter === 'end'} onClick={() => changeFilter('end')}>
            Arrivées
          </FilterChip>
          <FilterChip
            active={filter === 'selected'}
            onClick={() => changeFilter('selected')}
          >
            Sélectionnées
          </FilterChip>
          <span className="mx-1 h-3 w-px bg-border" aria-hidden />
          <FilterChip
            active={filter === 'character'}
            onClick={() => changeFilter('character')}
          >
            Personnages
          </FilterChip>
          <FilterChip
            active={filter === 'location'}
            onClick={() => changeFilter('location')}
          >
            Lieux
          </FilterChip>
          <span className="ml-auto text-[11px] text-muted-foreground">
            {displayEntries.length} image{displayEntries.length > 1 ? 's' : ''}
            {totalSceneCount > 0 &&
              ` · ${knownScenes.length}/${totalSceneCount} scène${totalSceneCount > 1 ? 's' : ''}`}
          </span>
        </div>

        {allEpisodes.length > 0 && (
          <div className="flex shrink-0 items-center gap-2 border-b bg-muted/10 px-6 py-2">
            <span className="shrink-0 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
              Épisode
            </span>
            <Select value={episodeSelectValue} onValueChange={changeEpisode}>
              <SelectTrigger className="h-8 flex-1 text-xs">
                <SelectValue placeholder="Épisode courant" />
              </SelectTrigger>
              <SelectContent className="max-h-60">
                <SelectItem value="all">Tous les épisodes</SelectItem>
                {allEpisodes.map((ep) => (
                  <SelectItem key={ep.episodeId} value={ep.episodeId}>
                    {ep.episodeTitle}
                    {ep.episodeId === sourceEpisodeId ? ' (courant)' : ''}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        {scenesForSelect.length > 0 && (
          <div className="flex shrink-0 items-center gap-2 border-b bg-muted/10 px-6 py-2">
            <span className="shrink-0 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
              Scène
            </span>
            <Select
              value={filterSceneId ?? '__all__'}
              onValueChange={(v) =>
                setFilterSceneId(v === '__all__' ? null : v)
              }
            >
              <SelectTrigger className="h-8 flex-1 text-xs">
                <SelectValue placeholder="Toutes les scènes" />
              </SelectTrigger>
              <SelectContent className="max-h-60">
                <SelectItem value="__all__">Toutes les scènes</SelectItem>
                {scenesForSelect.map((s) => (
                  <SelectItem key={s.sceneId} value={s.sceneId}>
                    {sceneSelectLabel(s)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
              <Spinner className="size-4" /> Chargement…
            </div>
          ) : groups.length === 0 ? (
            <p className="rounded-md border border-dashed bg-muted/10 px-3 py-6 text-center text-xs text-muted-foreground">
              Aucune image disponible dans les autres scènes de ce projet.
              Génère ou importe une image quelque part avant de revenir ici.
            </p>
          ) : (
            <div className="space-y-5">
              {groups.map((g) => (
                <SceneGroupSection
                  key={g.key}
                  title={g.title}
                  items={g.items}
                  sceneId={g.sceneId}
                  lazyVariants={lazyVariants}
                  variantsLoading={
                    g.sceneId ? variantsLoading.has(g.sceneId) : false
                  }
                  onLoadVariants={loadSceneVariants}
                  onPick={onClick}
                  picking={picking}
                  targetFrame={targetFrame}
                />
              ))}
            </div>
          )}
        </div>

        <DialogFooter className="shrink-0 border-t bg-muted/20 px-6 py-3">
          <div className="flex w-full items-center justify-between gap-2">
            {hasMore ? (
              <Button
                variant="outline"
                size="sm"
                disabled={loadingMore || loading}
                onClick={loadMore}
              >
                {loadingMore ? (
                  <>
                    <Spinner className="size-3.5" /> Chargement…
                  </>
                ) : (
                  <>Charger plus de scènes ({knownScenes.length}/{totalSceneCount})</>
                )}
              </Button>
            ) : null}
            <Button
              variant="outline"
              size="sm"
              className={hasMore ? undefined : 'ml-auto'}
              onClick={() => onOpenChange(false)}
            >
              Annuler
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function SceneGroupSection({
  title,
  items,
  sceneId,
  lazyVariants,
  variantsLoading,
  onLoadVariants,
  onPick,
  picking,
  targetFrame,
}: {
  title: string;
  items: EpisodeImageEntry[];
  sceneId: string | null;
  lazyVariants: boolean;
  variantsLoading: boolean;
  onLoadVariants: (sceneId: string) => void;
  onPick: (url: string) => void;
  picking: string | null;
  targetFrame: 'start' | 'end';
}) {
  const sectionRef = useRef<HTMLElement>(null);
  const triggeredRef = useRef(false);

  useEffect(() => {
    triggeredRef.current = false;
  }, [sceneId]);

  useEffect(() => {
    if (!lazyVariants || !sceneId || triggeredRef.current) return;
    const el = sectionRef.current;
    if (!el) return;

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting && !triggeredRef.current) {
          triggeredRef.current = true;
          onLoadVariants(sceneId);
        }
      },
      { rootMargin: '120px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [lazyVariants, sceneId, onLoadVariants]);

  return (
    <section ref={sectionRef} className="space-y-2">
      <div className="flex min-w-0 items-center gap-2">
        <h3
          className="truncate text-xs font-medium text-muted-foreground"
          title={title}
        >
          {title}
        </h3>
        {variantsLoading && (
          <Spinner className="size-3 shrink-0 text-muted-foreground" />
        )}
      </div>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-5">
        {items.map((e) => (
          <ImageTile
            key={`${e.origin}-${e.sceneId ?? e.catalogId ?? ''}-${e.frame ?? ''}-${e.url.slice(0, 32)}`}
            entry={e}
            picking={picking}
            targetFrame={targetFrame}
            onPick={onPick}
          />
        ))}
      </div>
    </section>
  );
}

function ImageTile({
  entry: e,
  picking,
  targetFrame,
  onPick,
}: {
  entry: EpisodeImageEntry;
  picking: string | null;
  targetFrame: 'start' | 'end';
  onPick: (url: string) => void;
}) {
  const isPicking = picking === e.url;
  const isCatalog = e.origin === 'character' || e.origin === 'location';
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
      type="button"
      onClick={() => onPick(e.url)}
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
