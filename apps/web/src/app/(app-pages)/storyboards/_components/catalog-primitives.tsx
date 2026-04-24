'use client';

/**
 * Image-first asset catalog (locations, characters, props).
 * Pattern inspired by Runway / LTX Studio: users upload images, the system
 * auto-labels each item as `${Type} ${position}`. No name, no description UI.
 */

import { cn } from '@/lib/utils';
import { Camera, Check, ImagePlus, Trash2 } from 'lucide-react';
import Image from 'next/image';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { NewElementDialog, type NewElementPayload } from './NewElementDialog';

// Nano Banana Pro inline-image cap
export const MAX_IMAGE_BYTES = 7 * 1024 * 1024;

export interface CatalogEntity {
  id: string;
  name: string;
  description: string;
  imageUrl?: string;
  category?: string;
}

interface CatalogGridProps<T extends CatalogEntity> {
  entities: T[];
  /** Singular noun used for auto-labeling, e.g. "Lieu" / "Personnage" / "Objet". */
  typeLabel: string;
  /** Build a full T from a seed — lets callers inject their extra fields. */
  factory: (seed: {
    id: string;
    name: string;
    imageUrl?: string;
    description?: string;
    category?: string;
  }) => T;
  /** Category options offered in the "New element" dialog. */
  categories?: string[];
  /** When provided, tiles become selectable (used for the active location). */
  selectedId?: string | null;
  onSelect?: (id: string) => void;
  onAddBulk: (entities: T[]) => void;
  onUpdate: (id: string, patch: Partial<Omit<T, 'id'>>) => void;
  onRemove: (id: string) => void;
}

/**
 * Full catalog renderer — the "+" tile, existing tiles, drag-and-drop on the zone.
 */
export function CatalogGrid<T extends CatalogEntity>({
  entities,
  typeLabel,
  factory,
  categories,
  selectedId,
  onSelect,
  onAddBulk,
  onUpdate,
  onRemove,
}: CatalogGridProps<T>) {
  const [isDragging, setIsDragging] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const selectable = typeof onSelect === 'function';

  const handleCreateStructured = (payload: NewElementPayload) => {
    const created = factory({
      id: crypto.randomUUID(),
      name: payload.name,
      imageUrl: payload.imageUrl,
      description: payload.description,
      category: payload.category === 'Auto' ? undefined : payload.category,
    });
    onAddBulk([created]);
    if (selectable && onSelect) onSelect(created.id);
  };

  const ingestFiles = async (filesLike: FileList | File[]) => {
    const files = Array.from(filesLike);
    if (files.length === 0) return;
    const valid = files.filter((f) => {
      if (!f.type.startsWith('image/')) {
        toast.error(`${f.name}: pas une image`);
        return false;
      }
      if (f.size > MAX_IMAGE_BYTES) {
        toast.error(`${f.name}: > 7 Mo`);
        return false;
      }
      return true;
    });
    if (valid.length === 0) return;
    const urls = await Promise.all(valid.map(fileToDataUrl));
    const base = entities.length + 1;
    const created = urls.map((imageUrl, i) =>
      factory({
        id: crypto.randomUUID(),
        name: `${typeLabel} ${base + i}`,
        imageUrl,
      }),
    );
    onAddBulk(created);
    if (selectable && onSelect && created[0]) onSelect(created[0].id);
  };

  return (
    <div
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          setIsDragging(true);
        }
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setIsDragging(false);
        if (e.dataTransfer.files.length > 0) void ingestFiles(e.dataTransfer.files);
      }}
      className={cn(
        'rounded-md p-1 transition',
        isDragging && 'bg-primary/5 ring-2 ring-primary/40 ring-offset-2',
      )}
    >
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <AddTile
          typeLabel={typeLabel}
          onOpenDialog={() => setDialogOpen(true)}
        />
        {entities.map((entity, index) => (
          <CatalogTile
            key={entity.id}
            entity={entity}
            label={entity.name || `${typeLabel} ${index + 1}`}
            isActive={entity.id === selectedId}
            onSelect={selectable ? () => onSelect!(entity.id) : undefined}
            onReplace={(url) =>
              onUpdate(entity.id, { imageUrl: url } as Partial<Omit<T, 'id'>>)
            }
            onRemove={() => onRemove(entity.id)}
          />
        ))}
      </div>

      {entities.length === 0 && (
        <p className="mt-2 px-1 text-center text-[11px] text-muted-foreground">
          Glissez-déposez des images ici, ou cliquez sur le «&nbsp;+&nbsp;».
        </p>
      )}

      <NewElementDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        typeLabel={typeLabel.toLowerCase()}
        categories={categories}
        onSave={handleCreateStructured}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// CatalogTile — one image tile
// ---------------------------------------------------------------------------

interface CatalogTileProps {
  entity: CatalogEntity;
  label: string;
  isActive?: boolean;
  onSelect?: () => void;
  onReplace: (dataUrl: string) => void;
  onRemove: () => void;
}

function CatalogTile({
  entity,
  label,
  isActive,
  onSelect,
  onReplace,
  onRemove,
}: CatalogTileProps) {
  const fileRef = useRef<HTMLInputElement>(null);
  const selectable = typeof onSelect === 'function';
  const hasImage = Boolean(entity.imageUrl);

  const pickReplacement = async (file: File) => {
    if (!file.type.startsWith('image/')) {
      toast.error("Ce n'est pas une image");
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      toast.error('Image trop lourde (max 7 Mo)');
      return;
    }
    onReplace(await fileToDataUrl(file));
  };

  const content = (
    <>
      {hasImage ? (
        <Image
          src={entity.imageUrl!}
          alt={label}
          fill
          sizes="(max-width: 768px) 50vw, 180px"
          className="object-cover"
          unoptimized
        />
      ) : (
        <PlaceholderThumb label={label} />
      )}
      <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-1 bg-gradient-to-t from-black/90 via-black/60 to-transparent px-2 py-1.5">
        <span className="truncate text-[11px] font-medium text-white">
          <span className="opacity-60">@</span>
          {label}
        </span>
        {isActive && (
          <span className="inline-flex shrink-0 items-center rounded-full bg-primary p-0.5 text-primary-foreground">
            <Check className="size-3" />
          </span>
        )}
      </div>
    </>
  );

  return (
    <div
      className={cn(
        'group relative aspect-square overflow-hidden rounded-md border bg-muted transition',
        isActive
          ? 'border-primary ring-2 ring-primary/40'
          : 'border-border hover:border-muted-foreground/40',
      )}
    >
      {selectable ? (
        <button
          type="button"
          onClick={onSelect}
          className="absolute inset-0 block w-full text-left"
          aria-label={`Sélectionner ${label}`}
        >
          {content}
        </button>
      ) : (
        <div className="absolute inset-0">{content}</div>
      )}

      {/* Hover actions */}
      <div className="absolute right-1 top-1 flex gap-1 opacity-0 transition group-hover:opacity-100 focus-within:opacity-100">
        <TileIconButton
          title="Remplacer l'image"
          onClick={() => fileRef.current?.click()}
        >
          <Camera className="size-3" />
        </TileIconButton>
        <TileIconButton
          title="Supprimer"
          danger
          onClick={() => {
            if (confirm(`Supprimer "${label}" ?`)) onRemove();
          }}
        >
          <Trash2 className="size-3" />
        </TileIconButton>
      </div>

      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void pickReplacement(f);
          e.target.value = '';
        }}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// AddTile — "+" tile, opens a multi-select file picker
// ---------------------------------------------------------------------------

function AddTile({
  typeLabel,
  onOpenDialog,
}: {
  typeLabel: string;
  onOpenDialog: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onOpenDialog}
      className="flex aspect-square flex-col items-center justify-center gap-1 rounded-md border-2 border-dashed border-muted-foreground/30 bg-muted/10 text-muted-foreground transition hover:border-primary/60 hover:bg-primary/5 hover:text-primary"
      title={`Nouveau ${typeLabel.toLowerCase()}`}
    >
      <ImagePlus className="size-5" />
      <span className="px-1 text-center text-[10px] font-medium leading-tight">
        Ajouter
      </span>
    </button>
  );
}

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

function TileIconButton({
  children,
  onClick,
  title,
  danger,
}: {
  children: React.ReactNode;
  onClick: () => void;
  title: string;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-label={title}
      className={cn(
        'flex size-6 items-center justify-center rounded bg-background/90 text-foreground shadow backdrop-blur transition hover:bg-background',
        danger && 'hover:bg-destructive hover:text-destructive-foreground',
      )}
    >
      {children}
    </button>
  );
}

function PlaceholderThumb({ label }: { label: string }) {
  const initial = label.trim().charAt(0).toUpperCase() || '?';
  const hue = [...label].reduce((acc, c) => acc + c.charCodeAt(0), 0) % 360;
  return (
    <div
      className="flex h-full w-full items-center justify-center text-xl font-bold text-white/85"
      style={{
        background: `linear-gradient(135deg, hsl(${hue} 70% 45%), hsl(${(hue + 60) % 360} 70% 35%))`,
      }}
    >
      {initial}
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
