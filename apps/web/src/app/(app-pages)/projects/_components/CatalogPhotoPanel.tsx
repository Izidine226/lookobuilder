'use client';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import {
  createCharacterAction,
  createLocationAction,
  describeCharacterAction,
<<<<<<< HEAD
  generateCatalogImageAction,
  updateCharacterAction,
  updateLocationAction,
} from '@/data/user/projects';
import { ImagePlus, Library, Plus, Sparkles, Upload, Wand2, X } from 'lucide-react';
=======
  updateCharacterAction,
  updateLocationAction,
} from '@/data/user/projects';
import { ImagePlus, Plus, Sparkles, Trash2, Wand2 } from 'lucide-react';
>>>>>>> 7db9430 (Améliore le pipeline de génération de scènes : export scene)
import { resizeImageToDataUrl } from './lib/resize-image';
import Image from 'next/image';
import { useRef, useState, useTransition } from 'react';
import { toast } from 'sonner';
import type { ProjectCharacter, ProjectLocation } from '../_domain/types';

export type CatalogLibraryImage = {
  id: string;
  name: string;
  kind: 'character' | 'location';
  imageUrl: string;
};

// Upper bound only — the resizer downstream handles compression.
export const MAX_IMAGE_BYTES = 50 * 1024 * 1024;

function extFromMime(mime: string): string {
  switch (mime.toLowerCase()) {
    case 'image/jpeg':
    case 'image/jpg':
      return 'jpg';
    case 'image/png':
      return 'png';
    case 'image/webp':
      return 'webp';
    default:
      return 'bin';
  }
}

type Entry = ProjectCharacter | ProjectLocation;

interface CatalogPhotoPanelProps<T extends Entry> {
  kind: 'character' | 'location';
  projectId: string;
  entries: T[];
  libraryImages: CatalogLibraryImage[];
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
  libraryImages,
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
            libraryImages={libraryImages.filter(
              (img) => img.imageUrl !== selected.imageUrl,
            )}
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
          visualDescriptor: null,
        } as Entry);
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
  libraryImages,
  onPatch,
}: {
  kind: 'character' | 'location';
  projectId: string;
  entry: Entry;
  libraryImages: CatalogLibraryImage[];
  onPatch: (next: Entry) => void;
}) {
  // Parent passes key={entry.id} — this component remounts on selection change,
  // so initial state is always in sync with the current entry.
  const [name, setName] = useState(entry.name);
  const [description, setDescription] = useState(entry.description);
  const [visualDescriptor, setVisualDescriptor] = useState(entry.visualDescriptor ?? '');
  const [imageUrl, setImageUrl] = useState<string | null>(entry.imageUrl);
  const [refImages, setRefImages] = useState<string[]>([]);
  const [genHint, setGenHint] = useState('');
  const [isLibraryOpen, setLibraryOpen] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [isAnalyzing, startAnalyzing] = useTransition();
  const [isGenerating, startGenerating] = useTransition();
  const fileRef = useRef<HTMLInputElement>(null);
  const refsFileRef = useRef<HTMLInputElement>(null);

  // Upload a single resized image through the Route Handler. Route
  // Handlers stream multipart bodies so they aren't subject to React's
  // server-action _arraySizeLimit. Returns the public HTTPS URL.
  const uploadImageFile = async (
    file: File,
    hint: string,
  ): Promise<string | null> => {
    const resizedDataUrl = await resizeImageToDataUrl(file);
    // Re-pack the resized data URL into a Blob so we POST exactly what
    // the user will see in the preview (avoids sending the raw multi-MB
    // original when the resizer trims it down).
    const match = resizedDataUrl.match(/^data:([^;]+);base64,(.+)$/);
    if (!match) {
      toast.error('Image illisible');
      return null;
    }
    const blob = await (await fetch(resizedDataUrl)).blob();
    const form = new FormData();
    form.append('file', new File([blob], `${hint}.${extFromMime(match[1])}`, { type: match[1] }));
    form.append('hint', hint);
    const res = await fetch('/api/catalog/upload-image', {
      method: 'POST',
      body: form,
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      toast.error(err?.error ?? `Upload échoué (${res.status})`);
      return null;
    }
    const json = (await res.json()) as { url?: string };
    return json.url ?? null;
  };

  const onFile = async (file: File) => {
    if (!file.type.startsWith('image/')) {
      toast.error('Ce n\'est pas une image');
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      toast.error('Image > 50 Mo — fichier trop gros.');
      return;
    }
    const url = await uploadImageFile(file, `catalog-${kind}-${entry.id}`);
    if (url) setImageUrl(url);
  };

  const addRefFromFile = async (file: File) => {
    if (!file.type.startsWith('image/')) {
      toast.error("Ce n'est pas une image");
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      toast.error('Image > 50 Mo — fichier trop gros.');
      return;
    }
    const url = await uploadImageFile(file, `ref-${kind}-${entry.id}`);
    if (!url) return;
    setRefImages((prev) =>
      (prev.includes(url) ? prev : [...prev, url]).slice(0, 8),
    );
  };

  const generate = () => {
    startGenerating(async () => {
      const res = await generateCatalogImageAction({
        projectId,
        kind,
        name,
        visualDescriptor: visualDescriptor || '',
        hint: genHint,
        referenceImages: refImages,
      });
      if (res?.data?.imageUrl) {
        setImageUrl(res.data.imageUrl);
        toast.success("Image générée — n'oublie pas d'enregistrer.");
      } else if (res?.serverError) {
        toast.error(res.serverError);
      }
    });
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
        visualDescriptor: visualDescriptor || null,
      });
      if (res?.data?.id) {
        onPatch({ ...entry, name, description, imageUrl, visualDescriptor: visualDescriptor || null });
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
            <div className="flex items-center justify-between">
              <Label>Description visuelle (pour l'IA)</Label>
              <Button
                variant="outline"
                size="sm"
                className={cn(
                  "h-8 gap-2 text-xs transition-all shadow-sm",
                  !imageUrl 
                    ? "opacity-50 cursor-not-allowed bg-muted/50" 
                    : "hover:bg-primary/10 hover:text-primary hover:border-primary/50 border-primary/20 bg-primary/5 text-primary/80"
                )}
                disabled={!imageUrl || isAnalyzing}
                onClick={() => {
                  if (!imageUrl) return;
                  startAnalyzing(async () => {
                    const res = await describeCharacterAction({
                      id: entry.id,
                      kind,
                      imageUrl,
                      name,
                    });
                    if (res?.data?.descriptor) {
                      setVisualDescriptor(res.data.descriptor);
                      toast.success('Description générée ! N\'oublie pas d\'enregistrer.');
                    } else if (res?.serverError) {
                      toast.error(res.serverError);
                    }
                  });
                }}
              >
                {isAnalyzing ? (
                  <span className="animate-pulse">Analyse...</span>
                ) : (
                  <>
                    <Sparkles className="size-3" />
                    Baguette magique
                  </>
                )}
              </Button>
            </div>
            <Input
              value={visualDescriptor}
              onChange={(e) => setVisualDescriptor(e.target.value)}
              placeholder="Description générée ou saisie manuelle..."
            />
          </div>

          <div className="space-y-1.5">
            <Label>Notes / Biographie</Label>
            <Textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={placeholder}
              rows={3}
            />
          </div>
        </div>
      </div>

      <div className="space-y-2 rounded-md border border-dashed bg-background/40 p-3">
        <div className="flex items-center justify-between">
          <Label className="text-xs uppercase tracking-wide text-muted-foreground">
            Références pour la génération
          </Label>
          <div className="flex items-center gap-1.5">
            <Button
              variant="outline"
              size="sm"
              className="h-8 gap-1.5 text-xs"
              onClick={() => refsFileRef.current?.click()}
              disabled={refImages.length >= 8}
            >
              <Upload className="size-3" />
              Importer
            </Button>
            <Dialog open={isLibraryOpen} onOpenChange={setLibraryOpen}>
              <DialogTrigger asChild>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8 gap-1.5 text-xs"
                  disabled={refImages.length >= 8 || libraryImages.length === 0}
                >
                  <Library className="size-3" />
                  Bibliothèque
                </Button>
              </DialogTrigger>
              <DialogContent className="max-w-2xl">
                <DialogHeader>
                  <DialogTitle>Choisir dans la bibliothèque</DialogTitle>
                </DialogHeader>
                <div className="grid max-h-[60vh] grid-cols-3 gap-2 overflow-y-auto sm:grid-cols-4">
                  {libraryImages.map((img) => {
                    const already = refImages.includes(img.imageUrl);
                    return (
                      <button
                        type="button"
                        key={img.id}
                        onClick={() => {
                          if (already) return;
                          setRefImages((prev) =>
                            [...prev, img.imageUrl].slice(0, 8),
                          );
                          setLibraryOpen(false);
                        }}
                        disabled={already}
                        className={cn(
                          'group relative aspect-square overflow-hidden rounded-md border text-left transition',
                          already
                            ? 'opacity-40'
                            : 'hover:border-primary hover:ring-2 hover:ring-primary/30',
                        )}
                      >
                        <Image
                          src={img.imageUrl}
                          alt={img.name}
                          fill
                          sizes="160px"
                          className="object-cover"
                          unoptimized
                        />
                        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/60 to-transparent px-2 py-1">
                          <span className="block truncate text-[10px] font-medium text-white">
                            {img.name}
                          </span>
                          <span className="block text-[9px] uppercase tracking-wide text-white/70">
                            {img.kind === 'character' ? 'Perso' : 'Lieu'}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </DialogContent>
            </Dialog>
          </div>
        </div>

        <input
          ref={refsFileRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={async (e) => {
            const files = Array.from(e.target.files ?? []);
            for (const f of files) {
              await addRefFromFile(f);
            }
            e.target.value = '';
          }}
        />

        {refImages.length === 0 ? (
          <p className="text-[11px] text-muted-foreground">
            Aucune référence. Importe une image ou pioche dans la bibliothèque,
            puis clique sur « Générer l'image ».
          </p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {refImages.map((url, i) => (
              <div
                key={`${i}-${url.slice(0, 32)}`}
                className="relative h-16 w-16 overflow-hidden rounded-md border"
              >
                <Image
                  src={url}
                  alt={`Référence ${i + 1}`}
                  fill
                  sizes="64px"
                  className="object-cover"
                  unoptimized
                />
                <button
                  type="button"
                  onClick={() =>
                    setRefImages((prev) => prev.filter((u) => u !== url))
                  }
                  className="absolute right-0.5 top-0.5 rounded-full bg-black/70 p-0.5 text-white transition hover:bg-black"
                  aria-label="Retirer la référence"
                >
                  <X className="size-3" />
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="space-y-1.5">
          <Label className="text-[11px] uppercase tracking-wide text-muted-foreground">
            Précisions (optionnel)
          </Label>
          <Textarea
            value={genHint}
            onChange={(e) => setGenHint(e.target.value)}
            placeholder={
              kind === 'character'
                ? 'Ex: tenue rouge, regard de profil, fond flou'
                : "Ex: vue de nuit avec bougies, ambiance hivernale, plan en contre-plongée"
            }
            rows={2}
            className="text-xs"
          />
          <p className="text-[10px] text-muted-foreground">
            Instructions ponctuelles ajoutées au prompt — non sauvegardées.
          </p>
        </div>

        <div className="flex items-center justify-end">
          <Button
            size="sm"
            variant="secondary"
            className="h-8 gap-2 text-xs"
            onClick={generate}
            disabled={
              isGenerating ||
              (!visualDescriptor.trim() &&
                !genHint.trim() &&
                refImages.length === 0)
            }
          >
            {isGenerating ? (
              <span className="animate-pulse">Génération…</span>
            ) : (
              <>
                <Wand2 className="size-3" />
                Générer l'image
              </>
            )}
          </Button>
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

