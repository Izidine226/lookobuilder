'use client';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Slider } from '@/components/ui/slider';
import { Spinner } from '@/components/ui/spinner';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import {
  Camera as CameraIcon,
  Check,
  Images,
  MessageSquare,
  Sparkles,
  Trash2,
} from 'lucide-react';
import Image from 'next/image';
import type { Character, Prop, Shot, ShotVideo } from '../_domain/types';
import { MAX_VARIANTS, MIN_VARIANTS } from '../_domain/types';
import { ShotAnimationPanel } from './ShotAnimationPanel';
import { TabBadge } from './TabBadge';

interface ShotEditorProps {
  shot: Shot;
  characters: Character[];
  props: Prop[];
  onDialogueChange: (value: string) => void;
  onToggleCharacter: (characterId: string) => void;
  onToggleProp: (propId: string) => void;
  onVariantCountChange: (count: number) => void;
  onGenerate: () => void;
  onSelectVariant: (variantId: string) => void;
  onVideoPatch: (patch: Partial<ShotVideo>) => void;
  onRemove: () => void;
}

export function ShotEditor({
  shot,
  characters,
  props,
  onDialogueChange,
  onToggleCharacter,
  onToggleProp,
  onVariantCountChange,
  onGenerate,
  onSelectVariant,
  onVideoPatch,
  onRemove,
}: ShotEditorProps) {
  const isGenerating = shot.status === 'generating';

  // Tiny badges in tab labels so state is visible without opening each one.
  const cast = shot.characterIds.length;
  const propCount = shot.propIds.length;
  const variantCount = shot.variants.length;

  return (
    <Card className="border-l-4 border-l-primary/60">
      <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0 pb-3">
        <CardTitle className="text-lg">Shot {shot.order}</CardTitle>
        <Button
          type="button"
          size="icon"
          variant="ghost"
          onClick={onRemove}
          aria-label="Supprimer le shot"
        >
          <Trash2 className="size-4" />
        </Button>
      </CardHeader>

      <CardContent className="pt-0">
        <Tabs defaultValue="elements" className="w-full">
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="elements" className="gap-1.5">
              <MessageSquare className="size-3.5" /> Éléments
              <TabBadge count={cast + propCount} />
            </TabsTrigger>
            <TabsTrigger value="variants" className="gap-1.5">
              <Images className="size-3.5" /> Variantes
              <TabBadge count={variantCount} highlight={variantCount > 0} />
            </TabsTrigger>
          </TabsList>

          {/* ─── Éléments: dialogue + cast + props ─────────────── */}
          <TabsContent value="elements" className="mt-4 space-y-4">
            <div className="space-y-2">
              <Label htmlFor={`dialogue-${shot.id}`}>
                Texte affiché sous le shot
              </Label>
              <Textarea
                id={`dialogue-${shot.id}`}
                placeholder="Dialogue ou narration affichée sous la photo finale"
                value={shot.dialogue}
                onChange={(e) => onDialogueChange(e.target.value)}
                rows={2}
              />
            </div>

            {characters.length > 0 ? (
              <div className="space-y-2">
                <Label>Personnages dans ce shot</Label>
                <div className="flex flex-wrap gap-2">
                  {characters.map((c, i) => {
                    const active = shot.characterIds.includes(c.id);
                    return (
                      <Badge
                        key={c.id}
                        variant={active ? 'default' : 'outline'}
                        className="cursor-pointer select-none"
                        onClick={() => onToggleCharacter(c.id)}
                      >
                        Personnage {i + 1}
                      </Badge>
                    );
                  })}
                </div>
              </div>
            ) : (
              <EmptyRefHint kind="personnage" />
            )}

            {props.length > 0 ? (
              <div className="space-y-2">
                <Label>Objets présents</Label>
                <div className="flex flex-wrap gap-2">
                  {props.map((p, i) => {
                    const active = shot.propIds.includes(p.id);
                    return (
                      <Badge
                        key={p.id}
                        variant={active ? 'default' : 'outline'}
                        className="cursor-pointer select-none"
                        onClick={() => onToggleProp(p.id)}
                      >
                        Objet {i + 1}
                      </Badge>
                    );
                  })}
                </div>
              </div>
            ) : (
              <EmptyRefHint kind="objet" />
            )}
          </TabsContent>

          {/* ─── Variantes: count + generate + grid selection ─── */}
          <TabsContent value="variants" className="mt-4 space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <div className="space-y-2 sm:max-w-sm sm:flex-1">
                <Label>
                  Nombre de variantes :{' '}
                  <strong>{shot.variantCount}</strong>
                </Label>
                <Slider
                  min={MIN_VARIANTS}
                  max={MAX_VARIANTS}
                  step={1}
                  value={[shot.variantCount]}
                  onValueChange={([v]) => onVariantCountChange(v)}
                />
              </div>
              <Button type="button" onClick={onGenerate} disabled={isGenerating}>
                {isGenerating ? (
                  <>
                    <Spinner className="mr-2 size-4" /> Génération…
                  </>
                ) : (
                  <>
                    <Sparkles className="mr-2 size-4" />
                    {shot.variants.length > 0 ? 'Régénérer' : 'Générer'}
                  </>
                )}
              </Button>
            </div>

            {shot.variants.length > 0 ? (
              <div className="space-y-2">
                <Label>Choisissez la meilleure prise</Label>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-5">
                  {shot.variants.map((v) => {
                    const selected = v.id === shot.selectedVariantId;
                    return (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() => onSelectVariant(v.id)}
                        className={cn(
                          'group relative aspect-[4/5] overflow-hidden rounded-md border-2 transition',
                          selected
                            ? 'border-primary ring-2 ring-primary/30'
                            : 'border-transparent hover:border-muted-foreground/30',
                        )}
                        aria-pressed={selected}
                      >
                        <Image
                          src={v.imageUrl}
                          alt="Shot variant"
                          fill
                          sizes="(max-width: 768px) 50vw, 20vw"
                          className="object-cover"
                          unoptimized
                        />
                        {selected && (
                          <div className="absolute right-1 top-1 rounded-full bg-primary p-1 text-primary-foreground">
                            <Check className="size-3" />
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-center gap-2 rounded-md border-2 border-dashed border-muted-foreground/25 bg-muted/20 p-6 text-sm text-muted-foreground">
                <CameraIcon className="size-4" />
                Pas encore de variantes — configurez la direction puis générez.
              </div>
            )}

            {/* Animation — visible dès qu'une variante est sélectionnée */}
            <ShotAnimationPanel shot={shot} onVideoPatch={onVideoPatch} />
          </TabsContent>
        </Tabs>
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Small UI helpers
// ---------------------------------------------------------------------------

function EmptyRefHint({ kind }: { kind: 'personnage' | 'objet' }) {
  return (
    <p className="rounded-md border border-dashed border-muted-foreground/30 bg-muted/20 px-3 py-2 text-xs text-muted-foreground">
      Aucun {kind} dans le catalogue — ajoutez-en un dans l&apos;onglet{' '}
      <strong className="text-foreground/80">
        {kind === 'personnage' ? 'Perso.' : 'Objets'}
      </strong>{' '}
      à gauche pour pouvoir le cocher ici.
    </p>
  );
}
