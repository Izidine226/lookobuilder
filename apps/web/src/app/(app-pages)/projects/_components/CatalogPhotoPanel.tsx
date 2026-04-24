'use client';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import {
  createCharacterAction,
  createLocationAction,
  updateCharacterAction,
  updateLocationAction,
} from '@/data/user/projects';
import { ImagePlus, Plus, Trash2 } from 'lucide-react';
import Image from 'next/image';
import { useRef, useState, useTransition } from 'react';
import { toast } from 'sonner';
import type { ProjectCharacter, ProjectLocation } from '../_domain/types';

export const MAX_IMAGE_BYTES = 7 * 1024 * 1024;

type Entry = ProjectCharacter | ProjectLocation;

interface CatalogPhotoPanelProps<T extends Entry> {
  kind: 'character' | 'location';
  projectId: string;
  entries: T[];
  onPatch: (next: T) => void;
  onCreate: (created: T) => void;
}

/**
 * Photo-first editor for the per-project catalog.
 * One tile per entry → click to edit (image, name, description) inline.
 * "Ajouter" tile opens a create row pre-filled with a default name.
 */
export function CatalogPhotoPanel<T extends Entry>({
  kind,
  projectId,
  entries,
  onPatch,
  onCreate,
}: CatalogPhotoPanelProps<T>) {
  const [selectedId, setSelectedId] = useState<string | null>(
    entries[0]?.id ?? null,
  );
  const selected = entries.find((e) => e.id === selectedId) ?? null;

  return (
    <div className="grid gap-4 md:grid-cols-[260px_1fr]">
      <TileGrid
        kind={kind}
        entries={entries}
        selectedId={selectedId}
        projectId={projectId}
        onSelect={setSelectedId}
        onCreate={(c) => {
          onCreate(c as T);
          setSelectedId(c.id);
        }}
      />

      <div>
        {selected ? (
          <EntryEditor
            key={selected.id}
            kind={kind}
            projectId={projectId}
            entry={selected}
            onPatch={onPatch}
          />
        ) : (
          <div className="flex h-40 items-center justify-center rounded-md border border-dashed text-sm text-muted-foreground">
            Sélectionne ou crée un élément.
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Tile grid + create tile
// ---------------------------------------------------------------------------

function TileGrid({
  kind,
  entries,
  selectedId,
  projectId,
  onSelect,
  onCreate,
}: {
  kind: 'character' | 'location';
  entries: Entry[];
  selectedId: string | null;
  projectId: string;
  onSelect: (id: string) => void;
  onCreate: (entry: Entry) => void;
}) {
  const [isCreating, startCreating] = useTransition();

  const create = () => {
    const defaultName =
      kind === 'character'
        ? `Personnage ${entries.length + 1}`
        : `Lieu ${entries.length + 1}`;
    startCreating(async () => {
      const action =
        kind === 'character' ? createCharacterAction : createLocationAction;
      const res = await action({
        projectId,
        name: defaultName,
        description: '',
      });
      if (res?.data?.id) {
        onCreate({
          id: res.data.id,
          name: res.data.name,
          description: res.data.description,
          imageUrl: null,
        });
      } else if (res?.serverError) {
        toast.error(res.serverError);
      }
    });
  };

  return (
    <div className="grid grid-cols-3 gap-2 md:grid-cols-2">
      <button
        type="button"
        onClick={create}
        disabled={isCreating}
        className="flex aspect-square flex-col items-center justify-center gap-1 rounded-md border-2 border-dashed border-muted-foreground/30 bg-muted/10 text-muted-foreground transition hover:border-primary/60 hover:text-primary"
      >
        <Plus className="size-5" />
        <span className="text-[10px] font-medium">Ajouter</span>
      </button>

      {entries.map((e) => (
        <button
          key={e.id}
          type="button"
          onClick={() => onSelect(e.id)}
          className={cn(
            'group relative aspect-square overflow-hidden rounded-md border bg-muted text-left transition',
            selectedId === e.id
              ? 'border-primary ring-2 ring-primary/30'
              : 'border-border hover:border-muted-foreground/40',
          )}
        >
          {e.imageUrl ? (
            <Image
              src={e.imageUrl}
              alt={e.name}
              fill
              sizes="160px"
              className="object-cover"
              unoptimized
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-[10px] text-muted-foreground">
              <ImagePlus className="size-5" />
            </div>
          )}
          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/60 to-transparent px-2 py-1">
            <span className="truncate text-[11px] font-medium text-white">
              {e.name}
            </span>
          </div>
        </button>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Entry editor (image upload + name + desc + delete)
// ---------------------------------------------------------------------------

function EntryEditor({
  kind,
  projectId,
  entry,
  onPatch,
}: {
  kind: 'character' | 'location';
  projectId: string;
  entry: Entry;
  onPatch: (next: Entry) => void;
}) {
  // Parent passes key={entry.id} — this component remounts on selection change,
  // so initial state is always in sync with the current entry.
  const [name, setName] = useState(entry.name);
  const [description, setDescription] = useState(entry.description);
  const [imageUrl, setImageUrl] = useState<string | null>(entry.imageUrl);
  const [isPending, startTransition] = useTransition();
  const fileRef = useRef<HTMLInputElement>(null);

  const onFile = async (file: File) => {
    if (!file.type.startsWith('image/')) {
      toast.error('Ce n\'est pas une image');
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      toast.error('Image > 7 Mo');
      return;
    }
    setImageUrl(await fileToDataUrl(file));
  };

  const save = () => {
    startTransition(async () => {
      const action =
        kind === 'character' ? updateCharacterAction : updateLocationAction;
      const res = await action({
        id: entry.id,
        projectId,
        name,
        description,
        imageUrl,
      });
      if (res?.data?.id) {
        onPatch({ ...entry, name, description, imageUrl });
        toast.success('Enregistré');
      } else if (res?.serverError) {
        toast.error(res.serverError);
      }
    });
  };

  const placeholder =
    kind === 'character'
      ? 'Ex: femme 30 ans, rousse, veste jean, regard déterminé'
      : 'Ex: petit café parisien, néons chauds, rue pavée derrière la vitrine';

  return (
    <div className="space-y-4 rounded-md border bg-muted/10 p-4">
      <div className="grid gap-4 sm:grid-cols-[200px_1fr]">
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          className={cn(
            'relative flex aspect-square items-center justify-center overflow-hidden rounded-md border-2 border-dashed transition',
            imageUrl
              ? 'border-transparent'
              : 'border-muted-foreground/30 hover:border-primary/60 hover:bg-primary/5',
          )}
        >
          {imageUrl ? (
            <Image
              src={imageUrl}
              alt={name}
              fill
              sizes="200px"
              className="object-cover"
              unoptimized
            />
          ) : (
            <div className="flex flex-col items-center gap-1 text-muted-foreground">
              <ImagePlus className="size-5" />
              <span className="text-xs">Photo</span>
            </div>
          )}
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void onFile(f);
            e.target.value = '';
          }}
        />

        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label>Nom</Label>
            <Input value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label>Description visuelle</Label>
            <Textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={placeholder}
              rows={4}
            />
            <p className="text-[11px] text-muted-foreground">
              Cette description est utilisée pour garder le personnage/lieu
              cohérent d'une scène à l'autre.
            </p>
          </div>
        </div>
      </div>

      <div className="flex items-center justify-end gap-2">
        <Button size="sm" onClick={save} disabled={isPending}>
          Enregistrer
        </Button>
      </div>
    </div>
  );
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}
