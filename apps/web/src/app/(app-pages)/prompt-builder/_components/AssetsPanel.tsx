'use client';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import {
  deleteAssetAction,
  upsertAssetAction,
} from '@/data/user/prompt-builder';
import { Plus, Trash2 } from 'lucide-react';
import Image from 'next/image';
import { useRef, useState, useTransition } from 'react';
import { toast } from 'sonner';
import type { PromptAsset } from '../_domain/types';

export const MAX_IMAGE_BYTES = 7 * 1024 * 1024;

interface AssetsPanelProps {
  assets: PromptAsset[];
  onChange: (next: PromptAsset[]) => void;
}

/**
 * Library of reusable visual references.
 * Upload + name + description. The category stays 'Auto' for now — we can add
 * a dropdown later without touching the server action.
 */
export function AssetsPanel({ assets, onChange }: AssetsPanelProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');
  const [draftDescription, setDraftDescription] = useState('');
  const [draftImage, setDraftImage] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const fileRef = useRef<HTMLInputElement>(null);

  const resetForm = () => {
    setEditingId(null);
    setDraftName('');
    setDraftDescription('');
    setDraftImage(null);
  };

  const startEdit = (asset: PromptAsset) => {
    setEditingId(asset.id);
    setDraftName(asset.name);
    setDraftDescription(asset.description);
    setDraftImage(asset.imageUrl);
  };

  const onFile = async (file: File) => {
    if (!file.type.startsWith('image/')) {
      toast.error('Ce n\'est pas une image');
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      toast.error('Image > 7 Mo');
      return;
    }
    setDraftImage(await fileToDataUrl(file));
  };

  const save = () => {
    const name = draftName.trim();
    if (!name) {
      toast.error('Nom requis');
      return;
    }
    startTransition(async () => {
      const res = await upsertAssetAction({
        id: editingId ?? undefined,
        name,
        category: 'Auto',
        imageUrl: draftImage,
        description: draftDescription,
      });
      if (res?.data?.asset) {
        const saved = res.data.asset;
        const next = editingId
          ? assets.map((a) => (a.id === saved.id ? saved : a))
          : [saved, ...assets];
        onChange(next);
        toast.success('Asset enregistré');
        resetForm();
      } else {
        toast.error('Échec de l\'enregistrement');
      }
    });
  };

  const remove = (id: string) => {
    if (!confirm('Supprimer cet asset ?')) return;
    startTransition(async () => {
      const res = await deleteAssetAction({ id });
      if (res?.data?.id) {
        onChange(assets.filter((a) => a.id !== id));
        if (editingId === id) resetForm();
      }
    });
  };

  return (
    <div className="space-y-4">
      {/* Form */}
      <div className="space-y-3 rounded-md border bg-muted/20 p-3">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          {editingId ? 'Modifier l\'asset' : 'Nouvel asset'}
        </p>

        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          className={cn(
            'relative flex h-32 w-full items-center justify-center overflow-hidden rounded-md border-2 border-dashed transition',
            draftImage
              ? 'border-transparent'
              : 'border-muted-foreground/30 hover:border-primary/60 hover:bg-primary/5',
          )}
        >
          {draftImage ? (
            <Image
              src={draftImage}
              alt="Asset preview"
              fill
              sizes="320px"
              className="object-cover"
              unoptimized
            />
          ) : (
            <div className="flex flex-col items-center gap-1 text-muted-foreground">
              <Plus className="size-5" />
              <span className="text-xs">Ajouter une image</span>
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

        <div className="space-y-1.5">
          <Label htmlFor="asset-name">Nom *</Label>
          <Input
            id="asset-name"
            value={draftName}
            onChange={(e) => setDraftName(e.target.value)}
            placeholder="cafe-interior"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="asset-desc">Description</Label>
          <Textarea
            id="asset-desc"
            value={draftDescription}
            onChange={(e) => setDraftDescription(e.target.value)}
            placeholder="Contexte, style, ambiance"
            rows={2}
          />
        </div>

        <div className="flex gap-2">
          <Button
            type="button"
            size="sm"
            onClick={save}
            disabled={isPending}
            className="flex-1"
          >
            {editingId ? 'Mettre à jour' : 'Créer'}
          </Button>
          {editingId && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={resetForm}
              disabled={isPending}
            >
              Annuler
            </Button>
          )}
        </div>
      </div>

      {/* List */}
      {assets.length === 0 ? (
        <p className="rounded-md border border-dashed border-muted-foreground/30 bg-muted/10 px-3 py-4 text-center text-xs text-muted-foreground">
          Aucun asset. Créez-en un avec le formulaire ci-dessus.
        </p>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          {assets.map((a) => (
            <div
              key={a.id}
              className={cn(
                'group relative aspect-square overflow-hidden rounded-md border bg-muted transition',
                editingId === a.id
                  ? 'border-primary ring-2 ring-primary/30'
                  : 'border-border hover:border-muted-foreground/40',
              )}
            >
              <button
                type="button"
                onClick={() => startEdit(a)}
                className="absolute inset-0 block w-full"
                aria-label={`Modifier ${a.name}`}
              >
                {a.imageUrl ? (
                  <Image
                    src={a.imageUrl}
                    alt={a.name}
                    fill
                    sizes="160px"
                    className="object-cover"
                    unoptimized
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-muted-foreground text-xs">
                    no image
                  </div>
                )}
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/60 to-transparent px-2 py-1">
                  <span className="truncate text-[11px] font-medium text-white">
                    <span className="opacity-60">@</span>
                    {a.name}
                  </span>
                </div>
              </button>
              <button
                type="button"
                onClick={() => remove(a.id)}
                className="absolute right-1 top-1 flex size-6 items-center justify-center rounded bg-background/90 text-foreground opacity-0 shadow transition hover:bg-destructive hover:text-destructive-foreground group-hover:opacity-100"
                aria-label={`Supprimer ${a.name}`}
              >
                <Trash2 className="size-3" />
              </button>
            </div>
          ))}
        </div>
      )}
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
