'use client';

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';
import type {
  SceneEditViewCharacter,
  SceneEditViewLocation,
} from '@/data/user/scenes';
import { Library, MapPin, Pencil, Shield, Sparkles, User } from 'lucide-react';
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
    <Card className="md:sticky md:top-4 md:h-fit">
      <CardHeader className="pb-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <CardTitle className="flex items-center gap-2 text-sm">
              <Library className="size-4 text-primary" /> Bibliothèque
            </CardTitle>
            <p className="text-[11px] text-muted-foreground">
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
                ? 'border-primary/40 bg-primary/10 text-primary hover:bg-primary/20'
                : 'cursor-not-allowed opacity-40',
            )}
          >
            <Shield className="size-3" />
            Diagnostic
          </button>
        </div>
      </CardHeader>
      <CardContent className="space-y-2 p-2 pt-0">
        <Tabs defaultValue="all" className="w-full">
          <TabsList className="grid w-full grid-cols-3">
            <TabsTrigger value="all" className="gap-1 text-[11px]">
              <Sparkles className="size-3" />
              Tous
              <Badge n={allOptions.length} />
            </TabsTrigger>
            <TabsTrigger value="characters" className="gap-1 text-[11px]">
              <User className="size-3" />
              Perso
              <Badge n={charOptions.length} />
            </TabsTrigger>
            <TabsTrigger value="locations" className="gap-1 text-[11px]">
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
              disabled={!activeField}
            />
          </TabsContent>
          <TabsContent value="characters" className="mt-3">
            <Grid
              options={charOptions}
              onClick={handleClick}
              onEdit={handleEdit}
              disabled={!activeField}
            />
          </TabsContent>
          <TabsContent value="locations" className="mt-3">
            <Grid
              options={locOptions}
              onClick={handleClick}
              onEdit={handleEdit}
              disabled={!activeField}
            />
          </TabsContent>
        </Tabs>
      </CardContent>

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
    </Card>
  );
}

function Grid({
  options,
  onClick,
  onEdit,
  disabled,
}: {
  options: MentionOption[];
  onClick: (o: MentionOption) => void;
  /** Open the edit modal for an option that already has a photo (e.g.
   *  to update the description, swap the photo, or sync to Kling Library). */
  onEdit: (o: MentionOption) => void;
  /** Disables tiles WITH a photo (insert blocked). Tiles WITHOUT a photo
   *  always remain clickable so the user can fix the missing reference. */
  disabled: boolean;
}) {
  if (options.length === 0) {
    return (
      <p className="rounded-md border border-dashed px-3 py-4 text-center text-[11px] text-muted-foreground">
        Aucun asset.
      </p>
    );
  }
  return (
    <div className="grid grid-cols-2 gap-1.5">
      {options.map((o) => {
        const missingPhoto = !o.imageUrl;
        const tileDisabled = disabled && !missingPhoto;
        return (
          <div
            key={`${o.kind}-${o.id}`}
            className={cn(
              'group relative aspect-square overflow-hidden rounded-md border bg-muted transition',
              tileDisabled
                ? 'opacity-60'
                : 'border-border hover:border-primary/60 hover:ring-2 hover:ring-primary/20',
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
                sizes="120px"
                className="pointer-events-none object-cover"
                unoptimized
              />
            ) : (
              <div className="pointer-events-none flex h-full w-full items-center justify-center text-muted-foreground">
                {o.kind === 'character' ? (
                  <User className="size-4" />
                ) : (
                  <MapPin className="size-4" />
                )}
              </div>
            )}
            <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/60 to-transparent px-1.5 py-1">
              <span className="block truncate text-[10px] font-medium text-white">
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
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onEdit(o);
                }}
                title={`Éditer @${o.name}`}
                aria-label={`Éditer @${o.name}`}
                className="absolute right-1 top-1 z-10 rounded bg-black/60 p-1 text-white opacity-0 backdrop-blur transition group-hover:opacity-100 hover:bg-black/80"
              >
                <Pencil className="size-3" />
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}

function Badge({ n }: { n: number }) {
  if (!n) return null;
  return (
    <span className="ml-0.5 rounded bg-muted px-1 text-[9px] tabular-nums">
      {n}
    </span>
  );
}
