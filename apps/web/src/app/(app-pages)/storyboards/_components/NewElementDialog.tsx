'use client';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { ChevronDown, ChevronUp, Plus, X } from 'lucide-react';
import Image from 'next/image';
import { useRef, useState } from 'react';
import { toast } from 'sonner';

export const MAX_IMAGE_BYTES = 7 * 1024 * 1024;

export interface NewElementPayload {
  name: string;
  category: string;
  description: string;
  imageUrl?: string; // first image kept as primary
  extraImageUrls: string[]; // additional reference images
}

interface NewElementDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Singular type label used for the title, e.g. "lieu" / "personnage". */
  typeLabel: string;
  /** Category options offered in the select (first one is the default). */
  categories?: string[];
  onSave: (payload: NewElementPayload) => void;
}

const DEFAULT_CATEGORIES = ['Auto'];

/**
 * Structured creation dialog for a catalog entity.
 * Collects one or more reference images + required `@reference-name` + optional metadata.
 * Stateless with respect to the collection — parent owns the list and persists the payload.
 */
export function NewElementDialog({
  open,
  onOpenChange,
  typeLabel,
  categories = DEFAULT_CATEGORIES,
  onSave,
}: NewElementDialogProps) {
  const [images, setImages] = useState<string[]>([]);
  const [name, setName] = useState('');
  const [category, setCategory] = useState(categories[0] ?? 'Auto');
  const [description, setDescription] = useState('');
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const reset = () => {
    setImages([]);
    setName('');
    setCategory(categories[0] ?? 'Auto');
    setDescription('');
    setAdvancedOpen(false);
  };

  const close = () => {
    onOpenChange(false);
    // defer reset so the dialog-close animation doesn't flash empty content
    setTimeout(reset, 200);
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
    setImages((prev) => [...prev, ...urls]);
  };

  const removeImage = (index: number) => {
    setImages((prev) => prev.filter((_, i) => i !== index));
  };

  const canSave = name.trim().length > 0;

  const handleSave = () => {
    if (!canSave) return;
    const [primary, ...rest] = images;
    onSave({
      name: name.trim(),
      category,
      description: description.trim(),
      imageUrl: primary,
      extraImageUrls: rest,
    });
    close();
  };

  return (
    <Dialog open={open} onOpenChange={(o) => (o ? onOpenChange(true) : close())}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Nouveau {typeLabel}</DialogTitle>
        </DialogHeader>

        <div className="space-y-5">
          {/* ─── Upload zone ─────────────────────────────────── */}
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
              if (e.dataTransfer.files.length > 0)
                void ingestFiles(e.dataTransfer.files);
            }}
            className={cn(
              'rounded-lg border-2 border-dashed border-muted-foreground/25 bg-muted/10 p-4 transition',
              isDragging && 'border-primary/60 bg-primary/5',
            )}
          >
            {images.length === 0 ? (
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="flex h-40 w-full flex-col items-center justify-center gap-2 text-muted-foreground transition hover:text-foreground"
              >
                <div className="flex size-12 items-center justify-center rounded-full bg-muted">
                  <Plus className="size-5" />
                </div>
                <span className="text-sm font-medium">Importer des images</span>
              </button>
            ) : (
              <div className="grid grid-cols-4 gap-2">
                {images.map((url, i) => (
                  <div
                    key={`${url.slice(0, 32)}-${i}`}
                    className="group relative aspect-square overflow-hidden rounded-md border bg-muted"
                  >
                    <Image
                      src={url}
                      alt={`Ref ${i + 1}`}
                      fill
                      sizes="120px"
                      className="object-cover"
                      unoptimized
                    />
                    <button
                      type="button"
                      onClick={() => removeImage(i)}
                      aria-label="Retirer l'image"
                      className="absolute right-1 top-1 flex size-5 items-center justify-center rounded-full bg-background/90 text-foreground opacity-0 shadow transition hover:bg-destructive hover:text-destructive-foreground group-hover:opacity-100"
                    >
                      <X className="size-3" />
                    </button>
                    {i === 0 && (
                      <span className="absolute bottom-1 left-1 rounded bg-primary px-1 text-[9px] font-medium uppercase text-primary-foreground">
                        Primaire
                      </span>
                    )}
                  </div>
                ))}
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="flex aspect-square flex-col items-center justify-center gap-1 rounded-md border-2 border-dashed border-muted-foreground/30 text-muted-foreground transition hover:border-primary/60 hover:text-primary"
                >
                  <Plus className="size-4" />
                  <span className="text-[10px] font-medium">Ajouter</span>
                </button>
              </div>
            )}
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files && e.target.files.length > 0)
                  void ingestFiles(e.target.files);
                e.target.value = '';
              }}
            />
          </div>

          {/* ─── Name + category ─────────────────────────────── */}
          <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
            <div className="space-y-1.5">
              <Label htmlFor="new-element-name">
                Nom de référence <span className="text-destructive">*</span>
              </Label>
              <div className="relative">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground">
                  @
                </span>
                <Input
                  id="new-element-name"
                  value={name}
                  onChange={(e) =>
                    setName(
                      e.target.value
                        .replace(/^@+/, '')
                        .replace(/\s+/g, '-')
                        .toLowerCase(),
                    )
                  }
                  placeholder="reference-name"
                  className="pl-7"
                />
              </div>
            </div>
            <div className="space-y-1.5 sm:min-w-[160px]">
              <Label htmlFor="new-element-category">Catégorie</Label>
              <Select value={category} onValueChange={setCategory}>
                <SelectTrigger id="new-element-category">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {categories.map((c) => (
                    <SelectItem key={c} value={c}>
                      {c}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* ─── Advanced settings (collapsible) ─────────────── */}
          <div>
            <button
              type="button"
              onClick={() => setAdvancedOpen((v) => !v)}
              className="flex items-center gap-1 text-sm font-medium text-muted-foreground transition hover:text-foreground"
            >
              Paramètres avancés
              {advancedOpen ? (
                <ChevronUp className="size-3.5" />
              ) : (
                <ChevronDown className="size-3.5" />
              )}
            </button>
            {advancedOpen && (
              <div className="mt-3 space-y-1.5">
                <Label htmlFor="new-element-description">
                  Description (optionnel)
                </Label>
                <Textarea
                  id="new-element-description"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Décrivez comment utiliser cette référence lorsqu'elle est mentionnée"
                  rows={3}
                />
              </div>
            )}
          </div>

          {/* ─── Actions ─────────────────────────────────────── */}
          <div className="flex items-center justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={close}>
              Annuler
            </Button>
            <Button type="button" onClick={handleSave} disabled={!canSave}>
              Enregistrer
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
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
