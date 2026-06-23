'use client';
import '../_components/scene-editor.css';
import { MediaLightbox } from './MediaLightbox';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';
import type {
  SceneEditViewCharacter,
  SceneEditViewLocation,
} from '@/data/user/scenes';
import {
  Library,
  MapPin,
  Pencil,
  Shield,
  Sparkles,
  User,
  Maximize2,
} from 'lucide-react';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import {
  AssetReferenceModal,
  type AssetReferenceTarget,
} from './AssetReferenceModal';
import type { MentionOption } from './MentionTextarea';
import { SeedanceDiagnosticDialog } from './SeedanceDiagnosticDialog';

interface LibraryPanelProps {
  projectId: string;
  characters: SceneEditViewCharacter[];
  locations: SceneEditViewLocation[];
  /** Called when an asset tile is clicked. Caller decides which textarea to
   *  inject into based on the last-focused field. */
  onInsert: (option: MentionOption) => void;
  /** Friendly hint about which field is currently active. */
  activeField: 'action' | 'dialogue' | null;
}

/**
 * Right-side library of project assets — characters and locations with
 * thumbnails. Click on a tile to insert `@name` into the last-focused
 * textarea. The Omni compiler picks up the @-mention automatically.
 *
 * Sticky on desktop so it stays visible as the user scrolls the editor.
 */
export function LibraryPanel({
  projectId,
  characters,
  locations,
  onInsert,
  activeField,
}: LibraryPanelProps) {
  const router = useRouter();
  const [editingTarget, setEditingTarget] = useState<AssetReferenceTarget | null>(
    null,
  );
  const [diagnosticOpen, setDiagnosticOpen] = useState(false);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  const charOptions: MentionOption[] = characters.map((c) => ({
    id: c.id,
    name: c.name,
    imageUrl: c.imageUrl,
    kind: 'character',
  }));
  const locOptions: MentionOption[] = locations.map((l) => ({
    id: l.id,
    name: l.name,
    imageUrl: l.imageUrl,
    kind: 'location',
  }));
  const allOptions: MentionOption[] = [...charOptions, ...locOptions];

  /**
   * Click behaviour:
   *   - tile WITH photo → insert @name into the last-focused textarea
   *   - tile WITHOUT photo → open the reference editor modal so the user
   *     can upload or AI-generate a photo before using the asset
   *
   * The "missing photo gate" matches what Phase 1 needs: an Omni
   * generation without reference photos breaks visual consistency.
   */
  const handleClick = (option: MentionOption) => {
    if (option.imageUrl) {
      onInsert(option);
      return;
    }
    if (option.kind === 'gallery') return;
    const source =
      option.kind === 'character'
        ? characters.find((c) => c.id === option.id)
        : locations.find((l) => l.id === option.id);
    if (!source) return;
    setEditingTarget({
      kind: option.kind,
      id: source.id,
      name: source.name,
      description: source.description,
      imageUrl: source.imageUrl,
      visualDescriptor: source.visualDescriptor ?? null,
      klingElementId: source.klingElementId ?? null,
    });
  };

  /** Pencil overlay — open the modal regardless of whether the asset
   *  already has a photo. Used to update description, swap photo, or
   *  sync with the Kling Element Library. */
  const handleEdit = (option: MentionOption) => {
    if (option.kind === 'gallery') return;
    const source =
      option.kind === 'character'
        ? characters.find((c) => c.id === option.id)
        : locations.find((l) => l.id === option.id);
    if (!source) return;
    setEditingTarget({
      kind: option.kind,
      id: source.id,
      name: source.name,
      description: source.description,
      imageUrl: source.imageUrl,
      visualDescriptor: source.visualDescriptor ?? null,
      klingElementId: source.klingElementId ?? null,
    });
  };

  const hasAnyPhoto = characters.some((c) => c.imageUrl) || locations.some((l) => l.imageUrl);

  return (
    <div className="se-content-card md:sticky md:top-4 md:h-fit">
      <div className="se-content-card-header pb-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5">
              <span className="se-icon-badge se-icon-badge--library">
                <Library className="size-3.5" />
              </span>
              <div>
                <h3 className="text-sm font-semibold">Bibliothèque</h3>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  {activeField ? (
                    <>
                      Clic = insère <code>@nom</code> dans{' '}
                      <strong className="text-foreground/80">
                        {activeField === 'action' ? 'Action' : 'Dialogue'}
                      </strong>
                      .
                    </>
                  ) : (
                    'Clique dans Action ou Dialogue, puis sélectionne un asset.'
                  )}
                </p>
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setDiagnosticOpen(true)}
            disabled={!hasAnyPhoto}
            title={
              hasAnyPhoto
                ? 'Diagnostic Seedance — vérifier quels assets passent la modération'
                : 'Ajoute au moins un asset avec photo pour lancer le diagnostic'
            }
            className={cn(
              'inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-1 text-[11px] transition',
              hasAnyPhoto
                ? 'border-primary/40 bg-primary/10 text-primary hover:bg-primary/20 hover:shadow-[0_0_10px_rgba(var(--primary),0.2)]'
                : 'cursor-not-allowed opacity-40 border-white/5 bg-white/5',
            )}
          >
            <Shield className="size-3" />
            Diagnostic
          </button>
        </div>
      </div>
      <div className="se-content-card-body p-2 pt-0">
        <Tabs defaultValue="all" className="w-full">
          <TabsList className="grid w-full grid-cols-3 bg-black/40 border border-white/5 backdrop-blur-sm rounded-lg p-1">
            <TabsTrigger value="all" className="gap-1 text-[11px] rounded-md data-[state=active]:bg-primary/20 data-[state=active]:text-primary transition-all">
              <Sparkles className="size-3" />
              Tous
              <Badge n={allOptions.length} />
            </TabsTrigger>
            <TabsTrigger value="characters" className="gap-1 text-[11px] rounded-md data-[state=active]:bg-primary/20 data-[state=active]:text-primary transition-all">
              <User className="size-3" />
              Perso
              <Badge n={charOptions.length} />
            </TabsTrigger>
            <TabsTrigger value="locations" className="gap-1 text-[11px] rounded-md data-[state=active]:bg-primary/20 data-[state=active]:text-primary transition-all">
              <MapPin className="size-3" />
              Lieux
              <Badge n={locOptions.length} />
            </TabsTrigger>
          </TabsList>

          <TabsContent value="all" className="mt-3">
            <Grid
              options={allOptions}
              onClick={handleClick}
              onEdit={handleEdit}
              onView={(url) => setLightboxUrl(url)}
              disabled={!activeField}
            />
          </TabsContent>
          <TabsContent value="characters" className="mt-3">
            <Grid
              options={charOptions}
              onClick={handleClick}
              onEdit={handleEdit}
              onView={(url) => setLightboxUrl(url)}
              disabled={!activeField}
            />
          </TabsContent>
          <TabsContent value="locations" className="mt-3">
            <Grid
              options={locOptions}
              onClick={handleClick}
              onEdit={handleEdit}
              onView={(url) => setLightboxUrl(url)}
              disabled={!activeField}
            />
          </TabsContent>
        </Tabs>
      </div>

      <AssetReferenceModal
        projectId={projectId}
        open={editingTarget !== null}
        onOpenChange={(open) => {
          if (!open) setEditingTarget(null);
        }}
        target={editingTarget}
        onSaved={() => {
          // Server component re-fetches; props refresh into the panel.
          router.refresh();
        }}
      />
      <SeedanceDiagnosticDialog
        characters={characters}
        locations={locations}
        open={diagnosticOpen}
        onOpenChange={setDiagnosticOpen}
      />
      
      <MediaLightbox
        open={!!lightboxUrl}
        onOpenChange={(open) => {
          if (!open) setLightboxUrl(null);
        }}
        url={lightboxUrl}
        title="Image de la Bibliothèque"
      />
    </div>
  );
}

function Grid({
  options,
  onClick,
  onEdit,
  onView,
  disabled,
}: {
  options: MentionOption[];
  onClick: (o: MentionOption) => void;
  onView: (url: string) => void;
  /** Open the edit modal for an option that already has a photo (e.g.
   *  to update the description, swap the photo, or sync to Kling Library). */
  onEdit: (o: MentionOption) => void;
  /** Disables tiles WITH a photo (insert blocked). Tiles WITHOUT a photo
   *  always remain clickable so the user can fix the missing reference. */
  disabled: boolean;
}) {
  const [visibleCount, setVisibleCount] = useState(12);

  if (options.length === 0) {
    return (
      <p className="rounded-md border border-dashed px-3 py-4 text-center text-[11px] text-muted-foreground">
        Aucun asset.
      </p>
    );
  }
  
  const visibleOptions = options.slice(0, visibleCount);
  
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
        {visibleOptions.map((o) => {
          const missingPhoto = !o.imageUrl;
        const tileDisabled = disabled && !missingPhoto;
        return (
          <div
            key={`${o.kind}-${o.id}`}
            className={cn(
              'group relative aspect-square overflow-hidden rounded-lg border transition-all duration-300',
              tileDisabled
                ? 'opacity-40 grayscale-[0.5]'
                : 'border-white/10 hover:border-primary/50 hover:shadow-[0_0_15px_rgba(var(--primary),0.2)] hover:-translate-y-0.5',
              missingPhoto && 'ring-1 ring-yellow-500/50',
            )}
          >
            <button
              type="button"
              onClick={() => onClick(o)}
              disabled={tileDisabled}
              title={
                missingPhoto
                  ? `Ajouter une photo de référence pour @${o.name}`
                  : disabled
                    ? 'Clique d\'abord dans Action ou Dialogue'
                    : `Insérer @${o.name}`
              }
              className={cn(
                'absolute inset-0 z-0',
                tileDisabled ? 'cursor-not-allowed' : 'cursor-pointer',
              )}
              aria-label={
                missingPhoto
                  ? `Ajouter une photo pour ${o.name}`
                  : `Insérer @${o.name}`
              }
            />
            {o.imageUrl ? (
              <Image
                src={o.imageUrl}
                alt={o.name}
                fill
                sizes="80px"
                className="pointer-events-none object-cover"
              />
            ) : (
              <div className="pointer-events-none flex h-full w-full items-center justify-center bg-black/40 text-muted-foreground/70 group-hover:text-primary/70 transition-colors">
                {o.kind === 'character' ? (
                  <User className="size-6" />
                ) : (
                  <MapPin className="size-6" />
                )}
              </div>
            )}
            <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black via-black/80 to-transparent pt-6 pb-1.5 px-2">
              <span className="block truncate text-[11px] font-medium text-white/90 group-hover:text-white transition-colors">
                <span className="opacity-60">@</span>
                {o.name}
              </span>
            </div>
            {!o.imageUrl && (
              <span className="pointer-events-none absolute right-1 top-1 rounded bg-yellow-500/80 px-1 py-0.5 text-[8px] font-bold text-black">
                !
              </span>
            )}
            {/* Pencil overlay — opens the AssetReferenceModal so the user
                can edit the description / swap the photo / sync with the
                Kling Element Library. Only shown for tiles that already
                have a photo (the missing-photo case opens the modal via
                the main click already). */}
            {!missingPhoto && (
              <div className="absolute right-1 top-1 z-10 flex flex-col gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (o.imageUrl) onView(o.imageUrl);
                  }}
                  title="Agrandir"
                  aria-label="Agrandir"
                  className="rounded-full bg-black/40 p-1.5 text-white/70 backdrop-blur-md transition-all hover:bg-primary/80 hover:text-white hover:scale-110"
                >
                  <Maximize2 className="size-3" />
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onEdit(o);
                  }}
                  title={`Éditer @${o.name}`}
                  aria-label={`Éditer @${o.name}`}
                  className="rounded-full bg-black/40 p-1.5 text-white/70 backdrop-blur-md transition-all hover:bg-primary/80 hover:text-white hover:scale-110"
                >
                  <Pencil className="size-3" />
                </button>
              </div>
            )}
          </div>
        );
      })}
      </div>
      {options.length > visibleCount && (
        <div className="flex justify-center">
          <button
            type="button"
            className="rounded-md border border-white/10 bg-white/5 px-4 py-1.5 text-xs text-muted-foreground transition hover:bg-white/10 hover:text-foreground"
            onClick={() => setVisibleCount((v) => v + 12)}
          >
            Voir plus ({options.length - visibleCount} restants)
          </button>
        </div>
      )}
    </div>
  );
}

function Badge({ n }: { n: number }) {
  if (!n) return null;
  return (
    <span className="ml-1 rounded-full bg-primary/20 text-primary px-1.5 py-0.5 text-[9px] font-medium tabular-nums border border-primary/20">
      {n}
    </span>
  );
}
