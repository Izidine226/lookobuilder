'use client';

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';
import type {
  SceneEditViewCharacter,
  SceneEditViewLocation,
} from '@/data/user/scenes';
import { Library, MapPin, Sparkles, User } from 'lucide-react';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import {
  AssetReferenceModal,
  type AssetReferenceTarget,
} from './AssetReferenceModal';
import type { MentionOption } from './MentionTextarea';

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
    });
  };

  return (
    <Card className="md:sticky md:top-4 md:h-fit">
      <CardHeader className="pb-3">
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
              disabled={!activeField}
            />
          </TabsContent>
          <TabsContent value="characters" className="mt-3">
            <Grid
              options={charOptions}
              onClick={handleClick}
              disabled={!activeField}
            />
          </TabsContent>
          <TabsContent value="locations" className="mt-3">
            <Grid
              options={locOptions}
              onClick={handleClick}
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
    </Card>
  );
}

function Grid({
  options,
  onClick,
  disabled,
}: {
  options: MentionOption[];
  onClick: (o: MentionOption) => void;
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
        // Insert is gated by `disabled`; the "fix missing photo" path stays
        // open regardless so the user can always fill the gap.
        const tileDisabled = disabled && !missingPhoto;
        return (
        <button
          key={`${o.kind}-${o.id}`}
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
            'group relative aspect-square overflow-hidden rounded-md border bg-muted transition',
            tileDisabled
              ? 'cursor-not-allowed opacity-60'
              : 'border-border hover:border-primary/60 hover:ring-2 hover:ring-primary/20',
            missingPhoto && 'ring-1 ring-yellow-500/50',
          )}
        >
          {o.imageUrl ? (
            <Image
              src={o.imageUrl}
              alt={o.name}
              fill
              sizes="120px"
              className="object-cover"
              unoptimized
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-muted-foreground">
              {o.kind === 'character' ? (
                <User className="size-4" />
              ) : (
                <MapPin className="size-4" />
              )}
            </div>
          )}
          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/60 to-transparent px-1.5 py-1">
            <span className="block truncate text-[10px] font-medium text-white">
              <span className="opacity-60">@</span>
              {o.name}
            </span>
          </div>
          {!o.imageUrl && (
            <span className="absolute right-1 top-1 rounded bg-yellow-500/80 px-1 py-0.5 text-[8px] font-bold text-black">
              !
            </span>
          )}
        </button>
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
