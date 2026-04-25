'use client';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import {
  enrichSceneAction,
  sequenceSceneAction,
  updateSceneAction,
  type SceneEditView,
} from '@/data/user/scenes';
import { cn } from '@/lib/utils';
import {
  ArrowLeft,
  Layers,
  ListOrdered,
  Save,
  Sparkles,
} from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { toast } from 'sonner';
import { actionPresets } from '../_domain/action-presets';
import { compileSceneToOmni } from '../_domain/omni-compiler';
import {
  stylePresetById,
  type StylePreset,
} from '../_domain/style-presets';
import { OmniPromptPanel } from './OmniPromptPanel';
import { ShotPlanPicker } from './ShotPlanPicker';

interface SimpleSceneEditorProps {
  view: SceneEditView;
}

interface Beat {
  action: string;
  dialogue: string;
}

/**
 * Scene-as-unit editor.
 *
 * Two text fields (action, dialogue), action presets that append a line,
 * project-style "Enrich" button (LLM rewrites both fields preserving the
 * substance), and "Sequence" button (LLM aligns each dialogue line with
 * an action beat for downstream image/video generation).
 */
export function SimpleSceneEditor({ view }: SimpleSceneEditorProps) {
  const [title, setTitle] = useState(view.scene.title);
  const [action, setAction] = useState(view.scene.action);
  const [dialogue, setDialogue] = useState(view.scene.dialogue);
  const [beats, setBeats] = useState<Beat[] | null>(null);

  const actionRef = useRef<HTMLTextAreaElement>(null);
  const dialogueRef = useRef<HTMLTextAreaElement>(null);

  const [isSaving, startSaving] = useTransition();
  const [isEnriching, setIsEnriching] = useState(false);
  const [isSequencing, setIsSequencing] = useState(false);

  const style: StylePreset = stylePresetById(view.projectStyle) ?? {
    id: 'natural',
    label: 'Naturel',
    tagline: '',
    prompt: '',
  };

  // Live Omni compilation. Recomputes whenever action/dialogue/style/cast
  // change. Pure function → no IO, safe in render.
  const omni = useMemo(
    () =>
      compileSceneToOmni({
        action,
        dialogue,
        characters: view.characters,
        style,
      }),
    [action, dialogue, view.characters, style],
  );

  const dirty =
    title !== view.scene.title ||
    action !== view.scene.action ||
    dialogue !== view.scene.dialogue;

  // Auto-clear beats if the user edits action/dialogue post-sequence.
  useEffect(() => {
    setBeats(null);
  }, [action, dialogue]);

  const save = () => {
    if (!dirty) return;
    startSaving(async () => {
      const res = await updateSceneAction({
        id: view.scene.id,
        projectId: view.projectId,
        title,
        action,
        dialogue,
      });
      if (res?.serverError) {
        toast.error(res.serverError);
        return;
      }
      toast.success('Scène enregistrée');
    });
  };

  const enrich = async () => {
    if (!action.trim() && !dialogue.trim()) {
      toast.error('Écris au moins quelque chose à enrichir.');
      return;
    }
    setIsEnriching(true);
    try {
      const res = await enrichSceneAction({
        sceneId: view.scene.id,
        action,
        dialogue,
        styleId: view.projectStyle,
      });
      if (res?.serverError) {
        toast.error(res.serverError);
        return;
      }
      if (res?.data) {
        setAction(res.data.action);
        setDialogue(res.data.dialogue);
        toast.success(`Enrichi au style « ${style.label} »`);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Échec');
    } finally {
      setIsEnriching(false);
    }
  };

  const sequence = async () => {
    if (!action.trim() && !dialogue.trim()) {
      toast.error('Rien à séquencer.');
      return;
    }
    setIsSequencing(true);
    try {
      const res = await sequenceSceneAction({ action, dialogue });
      if (res?.serverError) {
        toast.error(res.serverError);
        return;
      }
      if (res?.data?.beats) {
        setBeats(res.data.beats);
        toast.success(`${res.data.beats.length} beat(s) générés`);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Échec');
    } finally {
      setIsSequencing(false);
    }
  };

  const appendActionPreset = (text: string) => {
    setAction((prev) => (prev.trim() ? `${prev.trim()}\n${text}` : text));
  };

  return (
    <div className="mx-auto max-w-5xl p-6">
      {/* Header */}
      <header className="mb-4 flex flex-wrap items-center gap-3">
        <Link href={`/projects/${view.projectId}`}>
          <Button variant="ghost" size="sm">
            <ArrowLeft className="mr-1 size-4" /> Projet
          </Button>
        </Link>
        <div className="min-w-0 flex-1">
          <Input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Titre de la scène"
            className="border-none bg-transparent text-lg font-semibold focus-visible:ring-0 focus-visible:ring-offset-0"
          />
          <p className="text-xs text-muted-foreground">
            {view.episodeTitle && (
              <span>
                {view.episodeTitle} · style{' '}
                <span className="font-medium">{style.label}</span>
              </span>
            )}
          </p>
        </div>
        <Button onClick={save} disabled={!dirty || isSaving}>
          {isSaving ? (
            <Spinner className="mr-1 size-4" />
          ) : (
            <Save className="mr-1 size-4" />
          )}
          Enregistrer
        </Button>
      </header>

      <div className="grid gap-4 md:grid-cols-2">
        {/* Action */}
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <CardTitle className="flex items-center gap-2 text-base">
                <Layers className="size-4 text-primary" /> Action
              </CardTitle>
            </div>
            <p className="text-xs text-muted-foreground">
              Ce qui se passe à l'écran : positions, mouvements, regards,
              gestes. Une ligne = un beat.
            </p>
          </CardHeader>
          <CardContent className="space-y-3">
            <Textarea
              ref={actionRef}
              value={action}
              onChange={(e) => setAction(e.target.value)}
              rows={10}
              placeholder="Marie entre dans le café.
Elle s'assoit face à Paul.
Paul lève les yeux de son livre."
              className="font-mono text-sm"
            />
            <ShotPlanPicker
              targetRef={actionRef}
              value={action}
              onChange={setAction}
            />
            <div className="flex flex-wrap gap-1">
              {actionPresets.map((p) => {
                const Icon = p.icon;
                return (
                  <Button
                    key={p.id}
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => appendActionPreset(p.prompt)}
                    className="h-auto gap-1 px-2 py-1.5 text-[11px]"
                    title={p.prompt}
                  >
                    <Icon className="size-3" />
                    {p.label}
                  </Button>
                );
              })}
            </div>
          </CardContent>
        </Card>

        {/* Dialogue */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <ListOrdered className="size-4 text-primary" /> Dialogue
            </CardTitle>
            <p className="text-xs text-muted-foreground">
              Une réplique par ligne. Format : <code>Nom — réplique</code>.
            </p>
          </CardHeader>
          <CardContent className="space-y-3">
            <Textarea
              ref={dialogueRef}
              value={dialogue}
              onChange={(e) => setDialogue(e.target.value)}
              rows={14}
              placeholder={'Marie — Tu es là ?\nPaul — Depuis 20 minutes.'}
              className="font-mono text-sm"
            />
            <ShotPlanPicker
              targetRef={dialogueRef}
              value={dialogue}
              onChange={setDialogue}
            />
          </CardContent>
        </Card>
      </div>

      {/* AI helpers */}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="secondary"
          onClick={enrich}
          disabled={isEnriching || isSequencing}
        >
          {isEnriching ? (
            <Spinner className="mr-1 size-4" />
          ) : (
            <Sparkles className="mr-1 size-4" />
          )}
          Enrichir au style « {style.label} »
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={sequence}
          disabled={isEnriching || isSequencing}
        >
          {isSequencing ? (
            <Spinner className="mr-1 size-4" />
          ) : (
            <ListOrdered className="mr-1 size-4" />
          )}
          Séquencer action ↔ dialogue
        </Button>
        {style.tagline && (
          <span className="ml-auto text-[11px] text-muted-foreground">
            {style.tagline}
          </span>
        )}
      </div>

      {/* Live Omni-compatible prompt */}
      <div className="mt-4">
        <OmniPromptPanel result={omni} />
      </div>

      {/* Beats timeline */}
      {beats && beats.length > 0 && (
        <Card className="mt-4">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm">Séquence proposée</CardTitle>
            <p className="text-xs text-muted-foreground">
              Aperçu de l'alignement action ↔ dialogue. Cette timeline servira
              à découper la scène en plans pour la génération vidéo.
            </p>
          </CardHeader>
          <CardContent className="space-y-2">
            {beats.map((b, i) => (
              <div
                key={`beat-${i}`}
                className={cn(
                  'grid grid-cols-[40px_1fr_1fr] gap-3 rounded-md border bg-muted/10 p-2.5 text-xs',
                )}
              >
                <span className="rounded bg-primary/10 px-1.5 py-0.5 text-center text-[10px] font-semibold text-primary">
                  {i + 1}
                </span>
                <div>
                  <p className="text-[10px] uppercase tracking-wide text-muted-foreground">
                    Action
                  </p>
                  <p>{b.action || '—'}</p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wide text-muted-foreground">
                    Dialogue
                  </p>
                  <p>{b.dialogue || '(silence)'}</p>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
