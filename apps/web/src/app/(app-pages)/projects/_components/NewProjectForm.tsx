'use client';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Slider } from '@/components/ui/slider';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { createProjectAction } from '@/data/user/projects';
import { MapPin, Sparkles, Users } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { toast } from 'sonner';
import { geminiStoryDecomposer } from '../_domain/gemini-story-decomposer';
import type { StoryDecomposition } from '../_domain/story-decomposer';
import { DialogueModeToggle } from './DialogueModeToggle';

/**
 * Two-phase flow:
 *   1. User writes title + story, clicks "Décomposer avec l'IA".
 *      → we call Gemini, show the proposed scenes + characters + locations.
 *   2. User reviews + clicks "Créer le projet" → createProjectAction persists
 *      everything and we redirect to /projects/[id].
 * This keeps the LLM call idempotent (no DB write until the user validates).
 */
export function NewProjectForm() {
  const router = useRouter();
  const [title, setTitle] = useState('');
  const [story, setStory] = useState('');
  const [targetCount, setTargetCount] = useState(4);
  const [autoDialogues, setAutoDialogues] = useState(true);
  const [decomposition, setDecomposition] = useState<StoryDecomposition | null>(
    null,
  );
  const [isDecomposing, setIsDecomposing] = useState(false);
  const [isPersisting, startPersisting] = useTransition();

  const decompose = async () => {
    if (!title.trim()) return toast.error('Titre requis');
    if (story.trim().length < 20) {
      return toast.error('Écris au moins quelques phrases d\'histoire');
    }
    setIsDecomposing(true);
    try {
      const result = await geminiStoryDecomposer.decompose({
        title: title.trim(),
        story: story.trim(),
        targetSceneCount: targetCount,
        generateDialogues: autoDialogues,
      });
      setDecomposition(result);
      toast.success(
        `${result.scenes.length} scène${result.scenes.length > 1 ? 's' : ''} détectée${result.scenes.length > 1 ? 's' : ''}`,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Décomposition échouée');
    } finally {
      setIsDecomposing(false);
    }
  };

  const createProject = () => {
    if (!decomposition) return;
    startPersisting(async () => {
      try {
        const res = await createProjectAction({
          title: title.trim(),
          story: story.trim(),
          scenes: decomposition.scenes,
          suggestedCharacters: decomposition.suggestedCharacters,
          suggestedLocations: decomposition.suggestedLocations,
        });
        if (res?.data?.projectId) {
          toast.success('Projet créé');
          router.push(`/projects/${res.data.projectId}`);
        } else if (res?.serverError) {
          toast.error(res.serverError);
        }
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Échec de la création');
      }
    });
  };

  return (
    <div className="space-y-6">
      {/* Phase 1 — inputs */}
      <Card>
        <CardContent className="space-y-4 p-5">
          <div className="space-y-1.5">
            <Label htmlFor="project-title">Titre du projet</Label>
            <Input
              id="project-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ex: Marie et le livreur mystérieux"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="project-story">
              Histoire{' '}
              <span className="text-[11px] font-normal text-muted-foreground">
                (quelques paragraphes, personnages + lieux + action)
              </span>
            </Label>
            <Textarea
              id="project-story"
              value={story}
              onChange={(e) => setStory(e.target.value)}
              placeholder={`Ex: Marie reçoit un colis d'un livreur bizarre. Elle l'ouvre chez elle, découvre un vieux carnet, puis sort dans la rue. Paul, son voisin, la croise et lui demande ce qui se passe…`}
              rows={10}
            />
          </div>

          <div className="space-y-2">
            <Label>
              Nombre de scènes cible : <strong>{targetCount}</strong>
            </Label>
            <Slider
              min={1}
              max={10}
              step={1}
              value={[targetCount]}
              onValueChange={([v]) => setTargetCount(v)}
            />
          </div>

          <DialogueModeToggle
            autoDialogues={autoDialogues}
            onChange={setAutoDialogues}
          />

          <div className="flex justify-end">
            <Button
              type="button"
              onClick={decompose}
              disabled={isDecomposing}
            >
              {isDecomposing ? (
                <>
                  <Spinner className="mr-1 size-4" /> Décomposition…
                </>
              ) : (
                <>
                  <Sparkles className="mr-1 size-4" />
                  {decomposition ? 'Re-décomposer' : 'Décomposer avec l\'IA'}
                </>
              )}
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Phase 2 — preview + confirm */}
      {decomposition && (
        <>
          <PreviewCard
            title="Scènes"
            count={decomposition.scenes.length}
            icon="scene"
          >
            <ol className="space-y-2">
              {decomposition.scenes.map((s, i) => (
                <li
                  key={`${s.title}-${i}`}
                  className="rounded-md border bg-muted/10 p-3"
                >
                  <p className="text-sm font-medium">
                    {i + 1}. {s.title}
                  </p>
                  <p className="mt-1 line-clamp-3 text-xs text-muted-foreground">
                    {s.script}
                  </p>
                  <p className="mt-1.5 text-[11px] text-muted-foreground">
                    {s.characterNames.length > 0 && (
                      <span>👤 {s.characterNames.join(', ')}</span>
                    )}
                    {s.locationNames.length > 0 && (
                      <span className="ml-3">📍 {s.locationNames.join(', ')}</span>
                    )}
                  </p>
                </li>
              ))}
            </ol>
          </PreviewCard>

          <div className="grid gap-4 sm:grid-cols-2">
            <PreviewCard
              title="Personnages"
              count={decomposition.suggestedCharacters.length}
              icon="character"
            >
              <ul className="space-y-1.5">
                {decomposition.suggestedCharacters.map((c, i) => (
                  <li key={`${c.name}-${i}`} className="text-xs">
                    <span className="font-medium">{c.name}</span>
                    {c.description && (
                      <span className="text-muted-foreground"> — {c.description}</span>
                    )}
                  </li>
                ))}
              </ul>
            </PreviewCard>

            <PreviewCard
              title="Lieux"
              count={decomposition.suggestedLocations.length}
              icon="location"
            >
              <ul className="space-y-1.5">
                {decomposition.suggestedLocations.map((l, i) => (
                  <li key={`${l.name}-${i}`} className="text-xs">
                    <span className="font-medium">{l.name}</span>
                    {l.description && (
                      <span className="text-muted-foreground"> — {l.description}</span>
                    )}
                  </li>
                ))}
              </ul>
            </PreviewCard>
          </div>

          <div className="flex items-center justify-between rounded-md border border-primary/30 bg-primary/5 p-4">
            <div>
              <p className="text-sm font-medium">Prêt à créer le projet ?</p>
              <p className="text-xs text-muted-foreground">
                Tu pourras ensuite ajouter les photos des personnages et des lieux.
              </p>
            </div>
            <Button
              type="button"
              onClick={createProject}
              disabled={isPersisting}
            >
              {isPersisting ? (
                <>
                  <Spinner className="mr-1 size-4" /> Création…
                </>
              ) : (
                'Créer le projet'
              )}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}

function PreviewCard({
  title,
  count,
  icon,
  children,
}: {
  title: string;
  count: number;
  icon: 'scene' | 'character' | 'location';
  children: React.ReactNode;
}) {
  const Icon = icon === 'character' ? Users : icon === 'location' ? MapPin : Sparkles;
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-sm">
          <Icon className="size-4 text-primary" />
          {title}
          <span className="ml-1 rounded bg-muted px-1.5 text-[10px] tabular-nums text-muted-foreground">
            {count}
          </span>
        </CardTitle>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}
