'use client';

import { Button } from '@/components/ui/button';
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
import {
  deleteCharacterAction,
  upsertCharacterAction,
} from '@/data/user/prompt-builder';
import { Trash2, UserCircle } from 'lucide-react';
import Image from 'next/image';
import { useState, useTransition } from 'react';
import { toast } from 'sonner';
import type { PromptAsset, PromptCharacter } from '../_domain/types';

interface CharactersPanelProps {
  characters: PromptCharacter[];
  assets: PromptAsset[];
  onChange: (next: PromptCharacter[]) => void;
}

const NO_ASSET = '__none__';

/** Character cards with structured metadata — traits, outfit, voice, ref image. */
export function CharactersPanel({
  characters,
  assets,
  onChange,
}: CharactersPanelProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [traits, setTraits] = useState('');
  const [outfit, setOutfit] = useState('');
  const [voice, setVoice] = useState('');
  const [description, setDescription] = useState('');
  const [imageAssetId, setImageAssetId] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const resetForm = () => {
    setEditingId(null);
    setName('');
    setTraits('');
    setOutfit('');
    setVoice('');
    setDescription('');
    setImageAssetId(null);
  };

  const startEdit = (c: PromptCharacter) => {
    setEditingId(c.id);
    setName(c.name);
    setTraits(c.traits);
    setOutfit(c.outfit);
    setVoice(c.voice);
    setDescription(c.description);
    setImageAssetId(c.imageAssetId);
  };

  const save = () => {
    const trimmed = name.trim();
    if (!trimmed) {
      toast.error('Nom requis');
      return;
    }
    startTransition(async () => {
      const res = await upsertCharacterAction({
        id: editingId ?? undefined,
        name: trimmed,
        traits,
        outfit,
        voice,
        description,
        imageAssetId: imageAssetId ?? undefined,
      });
      if (res?.data?.character) {
        const saved = res.data.character;
        const next = editingId
          ? characters.map((c) => (c.id === saved.id ? saved : c))
          : [saved, ...characters];
        onChange(next);
        toast.success('Personnage enregistré');
        resetForm();
      } else {
        toast.error('Échec de l\'enregistrement');
      }
    });
  };

  const remove = (id: string) => {
    if (!confirm('Supprimer ce personnage ?')) return;
    startTransition(async () => {
      const res = await deleteCharacterAction({ id });
      if (res?.data?.id) {
        onChange(characters.filter((c) => c.id !== id));
        if (editingId === id) resetForm();
      }
    });
  };

  const assetById = new Map(assets.map((a) => [a.id, a]));

  return (
    <div className="space-y-4">
      {/* Form */}
      <div className="space-y-3 rounded-md border bg-muted/20 p-3">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          {editingId ? 'Modifier le personnage' : 'Nouveau personnage'}
        </p>

        <div className="space-y-1.5">
          <Label htmlFor="char-name">Nom *</Label>
          <Input
            id="char-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="mc, antagonist, narrator..."
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="char-image">Image de référence</Label>
          <Select
            value={imageAssetId ?? NO_ASSET}
            onValueChange={(v) => setImageAssetId(v === NO_ASSET ? null : v)}
          >
            <SelectTrigger id="char-image">
              <SelectValue placeholder="Aucune" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NO_ASSET}>Aucune</SelectItem>
              {assets.map((a) => (
                <SelectItem key={a.id} value={a.id}>
                  @{a.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1.5">
            <Label htmlFor="char-traits">Traits</Label>
            <Input
              id="char-traits"
              value={traits}
              onChange={(e) => setTraits(e.target.value)}
              placeholder="calme, roux, 30 ans"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="char-outfit">Tenue</Label>
            <Input
              id="char-outfit"
              value={outfit}
              onChange={(e) => setOutfit(e.target.value)}
              placeholder="pull gris, jean"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="char-voice">Voix</Label>
          <Input
            id="char-voice"
            value={voice}
            onChange={(e) => setVoice(e.target.value)}
            placeholder="grave, posée, accent parisien"
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="char-desc">Notes</Label>
          <Textarea
            id="char-desc"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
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
      {characters.length === 0 ? (
        <p className="rounded-md border border-dashed border-muted-foreground/30 bg-muted/10 px-3 py-4 text-center text-xs text-muted-foreground">
          Aucun personnage. Créez-en un avec le formulaire ci-dessus.
        </p>
      ) : (
        <div className="space-y-2">
          {characters.map((c) => {
            const asset = c.imageAssetId ? assetById.get(c.imageAssetId) : null;
            return (
              <div
                key={c.id}
                className={cn(
                  'group flex items-center gap-3 rounded-md border bg-muted/10 p-2 transition',
                  editingId === c.id
                    ? 'border-primary ring-2 ring-primary/30'
                    : 'border-border hover:border-muted-foreground/40',
                )}
              >
                <button
                  type="button"
                  onClick={() => startEdit(c)}
                  className="flex flex-1 items-center gap-3 text-left"
                >
                  <div className="relative size-10 shrink-0 overflow-hidden rounded-full bg-muted">
                    {asset?.imageUrl ? (
                      <Image
                        src={asset.imageUrl}
                        alt={c.name}
                        fill
                        sizes="40px"
                        className="object-cover"
                        unoptimized
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-muted-foreground">
                        <UserCircle className="size-5" />
                      </div>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">
                      <span className="text-muted-foreground">@</span>
                      {c.name}
                    </p>
                    <p className="truncate text-[11px] text-muted-foreground">
                      {[c.traits, c.voice].filter(Boolean).join(' · ') || '—'}
                    </p>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => remove(c.id)}
                  aria-label={`Supprimer ${c.name}`}
                  className="flex size-7 items-center justify-center rounded text-muted-foreground opacity-0 transition hover:bg-destructive hover:text-destructive-foreground group-hover:opacity-100"
                >
                  <Trash2 className="size-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
