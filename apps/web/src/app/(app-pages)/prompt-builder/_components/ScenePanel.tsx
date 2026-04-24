'use client';

import { Badge } from '@/components/ui/badge';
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
import { Separator } from '@/components/ui/separator';
import { Textarea } from '@/components/ui/textarea';
import {
  deleteSceneAction,
  upsertSceneAction,
} from '@/data/user/prompt-builder';
import { FilePlus, Save, Trash2 } from 'lucide-react';
import { useTransition } from 'react';
import { toast } from 'sonner';
import type {
  PromptAsset,
  PromptCharacter,
  PromptScene,
  SceneContent,
} from '../_domain/types';

interface ScenePanelProps {
  sceneId: string | null;
  title: string;
  content: SceneContent;
  scenes: PromptScene[];
  characters: PromptCharacter[];
  assets: PromptAsset[];
  onTitleChange: (v: string) => void;
  onContentChange: (next: SceneContent) => void;
  onSceneSaved: (scene: PromptScene) => void;
  onSceneDeleted: (id: string) => void;
  onLoadScene: (scene: PromptScene) => void;
  onNewScene: () => void;
}

const NO_SCENE = '__new__';

/**
 * Three-layer scene editor: Subject (which characters), Action (what happens),
 * References (extra image assets), plus camera/mood/style.
 */
export function ScenePanel({
  sceneId,
  title,
  content,
  scenes,
  characters,
  assets,
  onTitleChange,
  onContentChange,
  onSceneSaved,
  onSceneDeleted,
  onLoadScene,
  onNewScene,
}: ScenePanelProps) {
  const [isPending, startTransition] = useTransition();

  const patch = (p: Partial<SceneContent>) =>
    onContentChange({ ...content, ...p });

  const toggleCharacter = (id: string) => {
    const set = new Set(content.subjectCharacterIds);
    if (set.has(id)) set.delete(id);
    else set.add(id);
    patch({ subjectCharacterIds: Array.from(set) });
  };

  const toggleAsset = (id: string) => {
    const set = new Set(content.extraAssetIds);
    if (set.has(id)) set.delete(id);
    else set.add(id);
    patch({ extraAssetIds: Array.from(set) });
  };

  const save = () => {
    const trimmed = title.trim();
    if (!trimmed) {
      toast.error('Titre requis');
      return;
    }
    startTransition(async () => {
      const res = await upsertSceneAction({
        id: sceneId ?? undefined,
        title: trimmed,
        content,
      });
      if (res?.data?.scene) {
        onSceneSaved(res.data.scene);
        toast.success('Scène enregistrée');
      } else {
        toast.error('Échec de l\'enregistrement');
      }
    });
  };

  const remove = () => {
    if (!sceneId) return;
    if (!confirm('Supprimer cette scène ?')) return;
    startTransition(async () => {
      const res = await deleteSceneAction({ id: sceneId });
      if (res?.data?.id) {
        onSceneDeleted(res.data.id);
        toast.success('Scène supprimée');
      }
    });
  };

  return (
    <div className="flex h-full flex-col">
      {/* Header — scene selector + save / new */}
      <div className="flex shrink-0 items-center gap-2 border-b px-4 py-2.5">
        <Select
          value={sceneId ?? NO_SCENE}
          onValueChange={(v) => {
            if (v === NO_SCENE) {
              onNewScene();
            } else {
              const s = scenes.find((x) => x.id === v);
              if (s) onLoadScene(s);
            }
          }}
        >
          <SelectTrigger className="w-[220px]">
            <SelectValue placeholder="Choisir une scène" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NO_SCENE}>+ Nouvelle scène</SelectItem>
            {scenes.map((s) => (
              <SelectItem key={s.id} value={s.id}>
                {s.title}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <div className="ml-auto flex gap-1">
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={onNewScene}
            title="Nouvelle scène"
          >
            <FilePlus className="size-4" />
          </Button>
          <Button type="button" size="sm" onClick={save} disabled={isPending}>
            <Save className="mr-1 size-3.5" /> Enregistrer
          </Button>
          {sceneId && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={remove}
              disabled={isPending}
              aria-label="Supprimer la scène"
            >
              <Trash2 className="size-4" />
            </Button>
          )}
        </div>
      </div>

      {/* Body — form */}
      <div className="flex-1 space-y-5 overflow-y-auto p-4">
        <div className="space-y-1.5">
          <Label htmlFor="scene-title">Titre</Label>
          <Input
            id="scene-title"
            value={title}
            onChange={(e) => onTitleChange(e.target.value)}
            placeholder="Scène 1 — café matinal"
          />
        </div>

        <Separator />

        {/* Subject */}
        <section className="space-y-2">
          <h3 className="text-sm font-semibold">1. Sujet</h3>
          <p className="text-xs text-muted-foreground">
            Qui apparaît dans la scène (ordre = numérotation des tags
            <code className="mx-1 rounded bg-muted px-1">
              &lt;&lt;&lt;element_N&gt;&gt;&gt;
            </code>
            ).
          </p>
          {characters.length === 0 ? (
            <p className="rounded-md border border-dashed border-muted-foreground/30 px-3 py-2 text-xs text-muted-foreground">
              Créez un personnage à gauche pour commencer.
            </p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {characters.map((c) => {
                const active = content.subjectCharacterIds.includes(c.id);
                const order = content.subjectCharacterIds.indexOf(c.id);
                return (
                  <Badge
                    key={c.id}
                    variant={active ? 'default' : 'outline'}
                    className="cursor-pointer select-none"
                    onClick={() => toggleCharacter(c.id)}
                  >
                    {active && (
                      <span className="mr-1 rounded bg-background/25 px-1 text-[10px]">
                        {order + 1}
                      </span>
                    )}
                    @{c.name}
                  </Badge>
                );
              })}
            </div>
          )}
        </section>

        {/* Action */}
        <section className="space-y-2">
          <h3 className="text-sm font-semibold">2. Action</h3>
          <Textarea
            value={content.action}
            onChange={(e) => patch({ action: e.target.value })}
            placeholder="speaks softly to the other, looking out the window"
            rows={2}
          />
        </section>

        {/* References */}
        <section className="space-y-2">
          <h3 className="text-sm font-semibold">3. Références visuelles</h3>
          <p className="text-xs text-muted-foreground">
            Images supplémentaires — décor, style, mood board — num&eacute;rot&eacute;es
            <code className="mx-1 rounded bg-muted px-1">
              &lt;&lt;&lt;image_N&gt;&gt;&gt;
            </code>
            .
          </p>
          {assets.length === 0 ? (
            <p className="rounded-md border border-dashed border-muted-foreground/30 px-3 py-2 text-xs text-muted-foreground">
              Aucun asset. Ajoutez-en à gauche.
            </p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {assets.map((a) => {
                const active = content.extraAssetIds.includes(a.id);
                const order = content.extraAssetIds.indexOf(a.id);
                return (
                  <Badge
                    key={a.id}
                    variant={active ? 'default' : 'outline'}
                    className="cursor-pointer select-none"
                    onClick={() => toggleAsset(a.id)}
                  >
                    {active && (
                      <span className="mr-1 rounded bg-background/25 px-1 text-[10px]">
                        {order + 1}
                      </span>
                    )}
                    @{a.name}
                  </Badge>
                );
              })}
            </div>
          )}
        </section>

        <Separator />

        {/* Camera / mood / style */}
        <section className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="scene-camera">Caméra</Label>
            <Input
              id="scene-camera"
              value={content.camera}
              onChange={(e) => patch({ camera: e.target.value })}
              placeholder="medium close-up, shallow depth of field"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="scene-mood">Ambiance</Label>
            <Input
              id="scene-mood"
              value={content.mood}
              onChange={(e) => patch({ mood: e.target.value })}
              placeholder="calm, warm"
            />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="scene-style">Notes de style</Label>
            <Textarea
              id="scene-style"
              value={content.styleNotes}
              onChange={(e) => patch({ styleNotes: e.target.value })}
              placeholder="cinematic lighting, 35mm, muted palette"
              rows={2}
            />
          </div>
        </section>
      </div>
    </div>
  );
}
