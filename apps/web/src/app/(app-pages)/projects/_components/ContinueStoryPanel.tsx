'use client';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Slider } from '@/components/ui/slider';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { appendToProjectAction } from '@/data/user/projects';
import { useRouter } from 'next/navigation';
import { Plus, Sparkles } from 'lucide-react';
import { useState, useTransition } from 'react';
import { toast } from 'sonner';
import { geminiStoryDecomposer } from '../_domain/gemini-story-decomposer';
import { ActionCostHint } from '../../_components/ActionCostHint';
import { DialogueModeToggle } from './DialogueModeToggle';
import type {
  ProjectCharacter,
  ProjectDetail,
  ProjectEpisode,
  ProjectLocation,
} from '../_domain/types';
import type { StoryDecomposition } from '../_domain/story-decomposer';

interface ContinueStoryPanelProps {
  project: ProjectDetail['project'];
  episodes: ProjectEpisode[];
  characters: ProjectCharacter[];
  locations: ProjectLocation[];
}

type AppendTarget =
  | { kind: 'lastEpisode' }
  | { kind: 'newEpisode' };

const DEFAULT_NEW_SCENES = 2;

/**
 * "Continue the story" — propose new scenes that extend the existing arc.
 *
 * Flow: 2 phases like NewProjectForm. The user types the suite, we call the
 * extender (with previous scenes + catalog as context), preview, then commit
 * via appendToProjectAction (append-only — never touches existing scenes).
 */
export function ContinueStoryPanel({
  project,
  episodes,
  characters,
  locations,
}: ContinueStoryPanelProps) {
  const router = useRouter();
  // Flatten scenes from all episodes for the LLM context (chronological).
  const allScenes = episodes.flatMap((e) => e.scenes);
  const lastEpisode = episodes[episodes.length - 1];

  const [continuation, setContinuation] = useState('');
  const [targetCount, setTargetCount] = useState(DEFAULT_NEW_SCENES);
  const [target, setTarget] = useState<AppendTarget>({ kind: 'lastEpisode' });
  const [autoDialogues, setAutoDialogues] = useState(true);
  const [decomposition, setDecomposition] = useState<StoryDecomposition | null>(
    null,
  );
  const [isExtending, setIsExtending] = useState(false);
  const [isPersisting, startPersisting] = useTransition();

  const extend = async () => {
    if (continuation.trim().length < 20) {
      toast.error('Écris au moins quelques phrases de suite.');
      return;
    }
    setIsExtending(true);
    try {
      const result = await geminiStoryDecomposer.extend({
        title: project.title,
        previousStory: project.story,
        continuation: continuation.trim(),
        existingScenes: allScenes.map((s, i) => ({
          title: s.title,
          script: s.script,
          order: i + 1,
        })),
        existingCharacters: characters.map((c) => ({
          name: c.name,
          description: c.description,
        })),
        existingLocations: locations.map((l) => ({
          name: l.name,
          description: l.description,
        })),
        targetSceneCount: targetCount,
        generateDialogues: autoDialogues,
      });
      setDecomposition(result);
      toast.success(
        `${result.scenes.length} nouvelle${result.scenes.length > 1 ? 's' : ''} scène${result.scenes.length > 1 ? 's' : ''} proposée${result.scenes.length > 1 ? 's' : ''}`,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Extension échouée');
    } finally {
      setIsExtending(false);
    }
  };

  const append = () => {
    if (!decomposition) return;
    startPersisting(async () => {
      try {
        const res = await appendToProjectAction({
          projectId: project.id,
          scenes: decomposition.scenes,
          newCharacters: decomposition.suggestedCharacters,
          newLocations: decomposition.suggestedLocations,
          appendStory: continuation.trim(),
          target,
        });
        if (res?.serverError) {
          toast.error(res.serverError);
          return;
        }
        toast.success('Scènes ajoutées au projet.');
        setDecomposition(null);
        setContinuation('');
        // Refresh server-rendered hub so the new scenes show up.
        router.refresh();
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Échec de l\'ajout');
      }
    });
  };

  const lastEpisodeTitle = lastEpisode?.title ?? null;
  const lastEpisodeSceneCount = lastEpisode?.scenes.length ?? 0;

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Continuer l'histoire</CardTitle>
          {lastEpisodeTitle && (
            <p className="text-xs text-muted-foreground">
              Dernier épisode :{' '}
              <span className="font-medium">{lastEpisodeTitle}</span>{' '}
              ({lastEpisodeSceneCount} scène
              {lastEpisodeSceneCount > 1 ? 's' : ''}). L'IA partira de là.
            </p>
          )}
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="continuation">Suite de l'histoire</Label>
            <Textarea
              id="continuation"
              value={continuation}
              onChange={(e) => setContinuation(e.target.value)}
              placeholder="Ex: Le lendemain, Marie retrouve Paul au café. Ils discutent du carnet, et un inconnu les observe au loin…"
              rows={8}
            />
          </div>

          <div className="space-y-2">
            <Label>
              Nombre de nouvelles scènes : <strong>{targetCount}</strong>
            </Label>
            <Slider
              min={1}
              max={15}
              step={1}
              value={[targetCount]}
              onValueChange={([v]) => setTargetCount(v)}
            />
          </div>

          <DialogueModeToggle
            autoDialogues={autoDialogues}
            onChange={setAutoDialogues}
          />

          {/* Target episode picker */}
          {episodes.length > 0 && (
            <div className="space-y-2">
              <Label>Où ajouter ces scènes ?</Label>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setTarget({ kind: 'lastEpisode' })}
                  className={`flex-1 rounded-md border px-3 py-2 text-left text-xs transition ${
                    target.kind === 'lastEpisode'
                      ? 'border-primary bg-primary/5 ring-2 ring-primary/30'
                      : 'border-border hover:border-muted-foreground/40'
                  }`}
                >
                  <div className="font-medium">À la fin du dernier épisode</div>
                  {lastEpisodeTitle && (
                    <div className="text-muted-foreground">
                      → {lastEpisodeTitle}
                    </div>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setTarget({ kind: 'newEpisode' })}
                  className={`flex-1 rounded-md border px-3 py-2 text-left text-xs transition ${
                    target.kind === 'newEpisode'
                      ? 'border-primary bg-primary/5 ring-2 ring-primary/30'
                      : 'border-border hover:border-muted-foreground/40'
                  }`}
                >
                  <div className="font-medium">Dans un nouvel épisode</div>
                  <div className="text-muted-foreground">
                    → Épisode {episodes.length + 1}
                  </div>
                </button>
              </div>
            </div>
          )}

          <div className="flex justify-end">
            <Button type="button" onClick={extend} disabled={isExtending}>
              {isExtending ? (
                <>
                  <Spinner className="mr-1 size-4" /> Génération…
                </>
              ) : (
                <>
                  <Sparkles className="mr-1 size-4" />
                  {decomposition ? 'Re-générer' : 'Proposer la suite'}
                </>
              )}
              <ActionCostHint feature="extend_story" />
            </Button>
          </div>
        </CardContent>
      </Card>

      {decomposition && (
        <>
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-sm">
                <Sparkles className="size-4 text-primary" />
                Nouvelles scènes proposées
                <span className="ml-1 rounded bg-muted px-1.5 text-[10px] tabular-nums text-muted-foreground">
                  {decomposition.scenes.length}
                </span>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <ol className="space-y-2">
                {decomposition.scenes.map((s, i) => (
                  <li
                    key={`${s.title}-${i}`}
                    className="rounded-md border bg-muted/10 p-3"
                  >
                    <p className="text-sm font-medium">
                      {allScenes.length + i + 1}. {s.title}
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
            </CardContent>
          </Card>

          {(decomposition.suggestedCharacters.length > 0 ||
            decomposition.suggestedLocations.length > 0) && (
            <div className="grid gap-3 sm:grid-cols-2">
              {decomposition.suggestedCharacters.length > 0 && (
                <Card>
                  <CardHeader className="pb-3">
                    <CardTitle className="text-sm">
                      Nouveaux personnages
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <ul className="space-y-1.5 text-xs">
                      {decomposition.suggestedCharacters.map((c, i) => (
                        <li key={`${c.name}-${i}`}>
                          <span className="font-medium">{c.name}</span>
                          {c.description && (
                            <span className="text-muted-foreground">
                              {' '}— {c.description}
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>
                  </CardContent>
                </Card>
              )}
              {decomposition.suggestedLocations.length > 0 && (
                <Card>
                  <CardHeader className="pb-3">
                    <CardTitle className="text-sm">Nouveaux lieux</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <ul className="space-y-1.5 text-xs">
                      {decomposition.suggestedLocations.map((l, i) => (
                        <li key={`${l.name}-${i}`}>
                          <span className="font-medium">{l.name}</span>
                          {l.description && (
                            <span className="text-muted-foreground">
                              {' '}— {l.description}
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>
                  </CardContent>
                </Card>
              )}
            </div>
          )}

          <div className="flex items-center justify-between rounded-md border border-primary/30 bg-primary/5 p-4">
            <div>
              <p className="text-sm font-medium">Ajouter ces scènes au projet ?</p>
              <p className="text-xs text-muted-foreground">
                Append-only — les scènes existantes ne seront pas modifiées.
              </p>
            </div>
            <Button type="button" onClick={append} disabled={isPersisting}>
              {isPersisting ? (
                <>
                  <Spinner className="mr-1 size-4" /> Ajout…
                </>
              ) : (
                <>
                  <Plus className="mr-1 size-4" /> Ajouter
                </>
              )}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
