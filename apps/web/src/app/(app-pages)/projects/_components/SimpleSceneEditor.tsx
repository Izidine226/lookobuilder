'use client';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import {
  adaptSceneAction,
  enrichSceneAction,
  generateDialogueAction,
  sequenceSceneAction,
  updateSceneAction,
  type SceneEditView,
} from '@/data/user/scenes';
import { cn } from '@/lib/utils';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Layers,
  ListOrdered,
  MessageCircle,
  Save,
  Sparkles,
  Wand2,
} from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { toast } from 'sonner';
import { actionPresets } from '../_domain/action-presets';
import { compileSceneToOmni } from '../_domain/omni-compiler';
import { shotPlanByTag } from '../_domain/shot-plan-presets';
import {
  stylePresetById,
  type StylePreset,
} from '../_domain/style-presets';
import { ActionCostHint } from '../../_components/ActionCostHint';
import { LibraryPanel } from './LibraryPanel';
import { MentionTextarea, type MentionOption } from './MentionTextarea';
import { OmniPromptPanel } from './OmniPromptPanel';
import { SceneImagePanel } from './SceneImagePanel';
import { SceneNavSidebar } from './SceneNavSidebar';
import { SceneVideoPanel } from './SceneVideoPanel';
import { ShotPlanPicker } from './ShotPlanPicker';

interface SimpleSceneEditorProps {
  view: SceneEditView;
}

interface Beat {
  action: string;
  dialogue: string;
  shotPlan: string; // tag id from shot-plan-presets
  subjects: string[]; // character names from project cast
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
  const [actionPlan, setActionPlan] = useState(view.scene.actionPlan);
  const [openingBeat, setOpeningBeat] = useState<number>(
    view.scene.openingBeatSeconds,
  );
  const [closingBeat, setClosingBeat] = useState<number>(
    view.scene.closingBeatSeconds,
  );
  const [beats, setBeats] = useState<Beat[] | null>(null);

  const actionRef = useRef<HTMLTextAreaElement>(null);
  const dialogueRef = useRef<HTMLTextAreaElement>(null);
  // Tracks which textarea last received focus so the LibraryPanel knows
  // where to inject @-mentions when the user clicks an asset tile.
  const [activeField, setActiveField] = useState<'action' | 'dialogue' | null>(
    null,
  );

  // Mention options pulled from the project's catalogs.
  const mentionOptions: MentionOption[] = useMemo(
    () => [
      ...view.characters.map((c) => ({
        id: c.id,
        name: c.name,
        imageUrl: c.imageUrl,
        kind: 'character' as const,
      })),
      ...view.locations.map((l) => ({
        id: l.id,
        name: l.name,
        imageUrl: l.imageUrl,
        kind: 'location' as const,
      })),
    ],
    [view.characters, view.locations],
  );

  const insertMentionFromLibrary = (option: MentionOption) => {
    const target = activeField === 'dialogue' ? dialogueRef : actionRef;
    const setter = activeField === 'dialogue' ? setDialogue : setAction;
    const current = activeField === 'dialogue' ? dialogue : action;
    const ta = target.current;
    const cursor = ta?.selectionStart ?? current.length;
    const insertion = `@${option.name} `;
    const next = current.slice(0, cursor) + insertion + current.slice(cursor);
    setter(next);
    // Restore caret right after the insertion.
    const caret = cursor + insertion.length;
    requestAnimationFrame(() => {
      if (ta) {
        ta.focus();
        ta.setSelectionRange(caret, caret);
      }
    });
  };

  const [isSaving, startSaving] = useTransition();
  const [isEnriching, setIsEnriching] = useState(false);
  const [isSequencing, setIsSequencing] = useState(false);
  const [isAdapting, setIsAdapting] = useState(false);
  const [isGeneratingDialogue, setIsGeneratingDialogue] = useState(false);

  const style: StylePreset = stylePresetById(view.projectStyle) ?? {
    id: 'natural',
    label: 'Naturel',
    tagline: '',
    prompt: '',
  };

  // Prev / next scene resolution. The episode list is ordered by creation;
  // we just walk one step in either direction. When at the boundary, we
  // disable the matching button.
  const currentSceneIndex = view.episodeScenes.findIndex(
    (s) => s.id === view.scene.id,
  );
  const prevScene =
    currentSceneIndex > 0 ? view.episodeScenes[currentSceneIndex - 1] : null;
  const nextScene =
    currentSceneIndex >= 0 && currentSceneIndex < view.episodeScenes.length - 1
      ? view.episodeScenes[currentSceneIndex + 1]
      : null;
  const totalScenes = view.episodeScenes.length;

  // Live Omni compilation. Recomputes whenever action/dialogue/style/cast
  // change. Pure function → no IO, safe in render.
  const omni = useMemo(
    () =>
      compileSceneToOmni({
        action,
        actionPlan,
        dialogue,
        characters: view.characters,
        style,
      }),
    [action, actionPlan, dialogue, view.characters, style],
  );

  const dirty =
    title !== view.scene.title ||
    action !== view.scene.action ||
    dialogue !== view.scene.dialogue ||
    actionPlan !== view.scene.actionPlan;

  // Auto-clear beats if the user edits action/dialogue post-sequence.
  useEffect(() => {
    setBeats(null);
  }, [action, dialogue]);

  /**
   * Persist the editor's local state to the DB. Awaitable so callers can
   * chain it (e.g. flush pending edits before image generation — the
   * server-side generator reads from the DB, not from React state).
   */
  const persist = async (): Promise<boolean> => {
    const res = await updateSceneAction({
      id: view.scene.id,
      projectId: view.projectId,
      title,
      action,
      dialogue,
      actionPlan,
    });
    if (res?.serverError) {
      toast.error(res.serverError);
      return false;
    }
    return true;
  };

  const save = () => {
    if (!dirty) return;
    startSaving(async () => {
      const ok = await persist();
      if (ok) toast.success('Scène enregistrée');
    });
  };

  /**
   * Flush any pending text edits before a server action that reads the
   * scene from the DB (e.g. image generation). No-op if the scene is clean.
   */
  const flushBeforeGenerate = async (): Promise<void> => {
    if (!dirty) return;
    const ok = await persist();
    if (!ok) {
      throw new Error('Impossible de sauvegarder la scène avant la génération.');
    }
  };

  const generateDialogue = async () => {
    if (!action.trim()) {
      toast.error('Écris d\'abord l\'action — le dialogue en découle.');
      return;
    }
    if (view.characters.length === 0) {
      toast.error(
        'Aucun personnage dans le projet. Ajoutes-en avant de générer du dialogue.',
      );
      return;
    }
    if (
      dialogue.trim() &&
      !confirm('Cela va remplacer le dialogue existant. Continuer ?')
    ) {
      return;
    }
    setIsGeneratingDialogue(true);
    try {
      const res = await generateDialogueAction({
        action,
        characters: view.characters.map((c) => ({
          name: c.name,
          description: c.description,
        })),
        styleId: view.projectStyle,
        sceneTitle: title,
      });
      if (res?.serverError) {
        toast.error(res.serverError);
        return;
      }
      if (res?.data?.dialogue !== undefined) {
        setDialogue(res.data.dialogue);
        toast.success('Dialogue généré');
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Échec');
    } finally {
      setIsGeneratingDialogue(false);
    }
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

  const [adaptPrompt, setAdaptPrompt] = useState('');
  const [adaptOpen, setAdaptOpen] = useState(false);
  /** Optional structured "mise en situation" picked from cast — converts to
   *  a prefix injected ahead of the free-form instruction. Lets the user set
   *  the framing without typing it (and avoids @-typos since selections come
   *  straight from the project cast). */
  const [stagingFraming, setStagingFraming] = useState<string[]>([]);
  const [stagingFirstSpeaker, setStagingFirstSpeaker] = useState<string | null>(
    null,
  );
  /** When set, the user is reviewing an LLM proposal in the panel. They can
   *  still edit each field before clicking Appliquer (commit) or Annuler
   *  (discard). Keeping this transparent so the user sees + tweaks before
   *  the rewrite touches their canonical action / dialogue / plan. */
  const [adaptProposal, setAdaptProposal] = useState<{
    action: string;
    dialogue: string;
    actionPlan: string;
    openingBeatSeconds: number;
    closingBeatSeconds: number;
  } | null>(null);

  /** Compose the final prompt sent to the LLM: structured staging prefix
   *  (when any) + free-form user instruction. */
  const composeAdaptPrompt = (): string => {
    const parts: string[] = [];
    if (stagingFraming.length > 0) {
      parts.push(
        `Cadré(s) au démarrage : ${stagingFraming.map((n) => `@${n}`).join(', ')}.`,
      );
    }
    if (stagingFirstSpeaker) {
      parts.push(
        `Premier à parler/réagir : @${stagingFirstSpeaker}.`,
      );
    }
    if (adaptPrompt.trim()) parts.push(adaptPrompt.trim());
    return parts.join(' ');
  };

  const runAdapt = async () => {
    const finalPrompt = composeAdaptPrompt();
    if (!finalPrompt.trim()) {
      toast.error('Tape une instruction ou choisis une mise en situation.');
      return;
    }
    if (!action.trim() && !dialogue.trim()) {
      toast.error('Écris au moins quelque chose à adapter.');
      return;
    }
    setIsAdapting(true);
    try {
      const cast = view.characters.map((c) => c.name);
      const res = await adaptSceneAction({
        sceneId: view.scene.id,
        action,
        dialogue,
        actionPlan,
        cast,
        prompt: finalPrompt,
        styleId: view.projectStyle,
        previousSceneId: prevScene?.id,
      });
      if (res?.serverError) {
        toast.error(res.serverError);
        return;
      }
      if (res?.data) {
        setAdaptProposal({
          action: res.data.action,
          dialogue: res.data.dialogue,
          actionPlan: res.data.actionPlan,
          openingBeatSeconds: res.data.openingBeatSeconds ?? 0,
          closingBeatSeconds: res.data.closingBeatSeconds ?? 0,
        });
        toast.success('Proposition prête — relis et clique Appliquer.');
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Échec');
    } finally {
      setIsAdapting(false);
    }
  };

  const applyAdaptProposal = async () => {
    if (!adaptProposal) return;
    setAction(adaptProposal.action);
    setDialogue(adaptProposal.dialogue);
    setActionPlan(adaptProposal.actionPlan);
    setOpeningBeat(adaptProposal.openingBeatSeconds);
    setClosingBeat(adaptProposal.closingBeatSeconds);
    try {
      await updateSceneAction({
        id: view.scene.id,
        projectId: view.projectId,
        action: adaptProposal.action,
        dialogue: adaptProposal.dialogue,
        actionPlan: adaptProposal.actionPlan,
        openingBeatSeconds: adaptProposal.openingBeatSeconds,
        closingBeatSeconds: adaptProposal.closingBeatSeconds,
      });
    } catch {
      // Non-fatal — values are in state and will persist on next blur.
    }
    setAdaptProposal(null);
    setAdaptOpen(false);
    setAdaptPrompt('');
    toast.success('Scène adaptée (action + dialogue + plan)');
  };

  const sequence = async () => {
    if (!action.trim() && !dialogue.trim()) {
      toast.error('Rien à séquencer.');
      return;
    }
    setIsSequencing(true);
    try {
      const res = await sequenceSceneAction({
        action,
        dialogue,
        cast: view.characters.map((c) => c.name),
      });
      if (res?.serverError) {
        toast.error(res.serverError);
        return;
      }
      if (res?.data?.beats) {
        setBeats(res.data.beats);
        toast.success(`${res.data.beats.length} plan(s) découpés`);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Échec');
    } finally {
      setIsSequencing(false);
    }
  };

  /**
   * Apply the AI's shot list back into the editable fields.
   * Action gets one tagged line per beat: "[GP] Marie regarde Paul."
   * Dialogue gets the same chronological order, blank lines for silences.
   * After this, the Omni compiler picks up the [TAG]s automatically.
   */
  const applyBeats = () => {
    if (!beats || beats.length === 0) return;
    const newAction = beats
      .map((b) => `[${b.shotPlan}] ${b.action}`.trim())
      .join('\n');
    const newDialogue = beats
      .map((b) => b.dialogue.trim())
      .filter((line, i, all) => line.length > 0 || all[i + 1]?.length > 0)
      .join('\n');
    setAction(newAction);
    setDialogue(newDialogue);
    setBeats(null);
    toast.success('Shot list appliquée à la scène');
  };

  const appendActionPreset = (text: string) => {
    setAction((prev) => (prev.trim() ? `${prev.trim()}\n${text}` : text));
  };

  return (
    <div className="mx-auto flex max-w-7xl gap-4 p-6">
      {view.episodeScenes.length > 1 && (
        <SceneNavSidebar
          projectId={view.projectId}
          episodeTitle={view.episodeTitle}
          scenes={view.episodeScenes}
          activeSceneId={view.scene.id}
        />
      )}
      <div className="min-w-0 flex-1">
      {/* Header */}
      <header className="mb-4 flex flex-wrap items-center gap-2">
        <Link href={`/projects/${view.projectId}`}>
          <Button variant="ghost" size="sm">
            <ArrowLeft className="mr-1 size-4" /> Projet
          </Button>
        </Link>

        {/* Prev / next scene navigation in the same episode. */}
        {prevScene ? (
          <Link
            href={`/projects/${view.projectId}/scenes/${prevScene.id}`}
            title={`Précédente : ${prevScene.title}`}
          >
            <Button variant="outline" size="sm">
              <ChevronLeft className="mr-1 size-4" />
              Précédente
            </Button>
          </Link>
        ) : (
          <Button variant="outline" size="sm" disabled>
            <ChevronLeft className="mr-1 size-4" /> Précédente
          </Button>
        )}
        {totalScenes > 1 && currentSceneIndex >= 0 && (
          <span className="rounded bg-muted px-2 py-1 text-[11px] tabular-nums text-muted-foreground">
            Scène {currentSceneIndex + 1}/{totalScenes}
          </span>
        )}
        {nextScene ? (
          <Link
            href={`/projects/${view.projectId}/scenes/${nextScene.id}`}
            title={`Suivante : ${nextScene.title}`}
          >
            <Button variant="outline" size="sm">
              Suivante
              <ChevronRight className="ml-1 size-4" />
            </Button>
          </Link>
        ) : (
          <Button variant="outline" size="sm" disabled>
            Suivante <ChevronRight className="ml-1 size-4" />
          </Button>
        )}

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

      {/* Adapter trigger — placed before action / dialogue cards because it's
          the action that re-orchestrates everything below. The actual panel
          is rendered further down (just under the AI helpers row) so the
          page doesn't jump on toggle. */}
      <div className="mt-2 flex items-center gap-2">
        <Button
          type="button"
          variant={adaptOpen ? 'default' : 'outline'}
          onClick={() => setAdaptOpen((v) => !v)}
          disabled={isEnriching || isSequencing || isAdapting}
          title="Réécrit action + dialogue + plan caméra de façon cohérente, à partir d'une mise en situation et d'une instruction libre."
        >
          {isAdapting ? (
            <Spinner className="mr-1 size-4" />
          ) : (
            <Wand2 className="mr-1 size-4" />
          )}
          Adapter avec un prompt
          {(stagingFraming.length > 0 || stagingFirstSpeaker || adaptPrompt.trim()) && (
            <span className="ml-1.5 rounded bg-primary-foreground/20 px-1 text-[10px]">
              actif
            </span>
          )}
        </Button>
      </div>
      {adaptOpen && (
        <div className="rounded-md border bg-muted/10 p-3" data-adapt-panel>
          {/* Mini-résumé de la scène précédente — info minimale : qui a
              parlé en dernier. La vidéo peut diverger du script, donc on
              n'infère pas qui doit cadrer / relancer ; c'est à l'utilisateur
              de le préciser via la mise en situation ci-dessous. */}
          {prevScene?.lastSpeaker && (
            <div className="mb-3 rounded-md border border-primary/30 bg-primary/5 p-2 text-[11px]">
              <span className="text-muted-foreground">
                Scène précédente — dernier à parler :{' '}
              </span>
              <strong>@{prevScene.lastSpeaker}</strong>
              {prevScene.lastLine && (
                <span className="italic text-muted-foreground">
                  {' '}— « {prevScene.lastLine} »
                </span>
              )}
            </div>
          )}

          {/* Structured "mise en situation" FIRST — it sets the cadre +
              first speaker that drive everything else (action, dialogue,
              plan caméra). Selections become a prefix injected ahead of
              the free-form prompt below. No @-typos: choices come from the
              project cast directly. */}
          {view.characters.length > 0 && (
            <div className="rounded-md border bg-background/60 p-2">
              <p className="mb-1 text-[10px] uppercase tracking-wide text-muted-foreground">
                Mise en situation (optionnelle)
              </p>
              <div className="flex flex-wrap gap-3">
                <div className="flex flex-col gap-1">
                  <span className="text-[11px] text-muted-foreground">
                    Cadré(s) au démarrage
                  </span>
                  <div className="flex flex-wrap gap-1">
                    {view.characters.map((c) => {
                      const active = stagingFraming.includes(c.name);
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() =>
                            setStagingFraming((prev) =>
                              active
                                ? prev.filter((n) => n !== c.name)
                                : [...prev, c.name],
                            )
                          }
                          className={cn(
                            'rounded border px-2 py-0.5 text-[11px] transition',
                            active
                              ? 'border-primary bg-primary/15 text-primary'
                              : 'border-border bg-background hover:bg-muted/30',
                          )}
                        >
                          @{c.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div className="flex flex-col gap-1">
                  <span className="text-[11px] text-muted-foreground">
                    Premier à parler / réagir
                  </span>
                  <div className="flex flex-wrap gap-1">
                    <button
                      type="button"
                      onClick={() => setStagingFirstSpeaker(null)}
                      className={cn(
                        'rounded border px-2 py-0.5 text-[11px] transition',
                        stagingFirstSpeaker === null
                          ? 'border-primary bg-primary/15 text-primary'
                          : 'border-border bg-background hover:bg-muted/30',
                      )}
                    >
                      —
                    </button>
                    {view.characters.map((c) => {
                      const active = stagingFirstSpeaker === c.name;
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() =>
                            setStagingFirstSpeaker(active ? null : c.name)
                          }
                          className={cn(
                            'rounded border px-2 py-0.5 text-[11px] transition',
                            active
                              ? 'border-primary bg-primary/15 text-primary'
                              : 'border-border bg-background hover:bg-muted/30',
                          )}
                        >
                          @{c.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          )}

          <Label htmlFor="adapt-prompt" className="mt-3 block text-xs">
            Instruction pour adapter la scène
            {prevScene && (
              <span className="ml-1.5 rounded bg-primary/15 px-1 py-0.5 text-[10px] uppercase tracking-wide text-primary">
                contexte : scène précédente
              </span>
            )}
          </Label>
          {prevScene && (
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              En cas d'incohérence avec la scène précédente, n'hésite pas à
              préciser qui est cadré, qui parle en premier, et l'attitude
              attendue (utilise <code>@</code> pour mentionner un personnage).
            </p>
          )}
          <MentionTextarea
            id="adapt-prompt"
            value={adaptPrompt}
            onChange={setAdaptPrompt}
            options={mentionOptions}
            placeholder={
              prevScene
                ? 'Ex : "enchaîne sur la fin de la scène précédente", "garde la même tension mais déplace l\'action sur @Marie", "ajoute une réplique d\'ouverture qui répond à @Paul"…'
                : 'Ex : "rends @Marie plus hésitante", "raccourcis le dialogue à 5s", "commence par une question"…'
            }
            rows={3}
            className="mt-1 text-sm"
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                e.preventDefault();
                void runAdapt();
              }
            }}
          />
          <div className="mt-2 flex items-center justify-end gap-2">
            <span className="mr-auto text-[10px] text-muted-foreground">
              ⌘/Ctrl + Entrée pour lancer
            </span>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => {
                setAdaptOpen(false);
                setAdaptPrompt('');
                setAdaptProposal(null);
                setStagingFraming([]);
                setStagingFirstSpeaker(null);
              }}
              disabled={isAdapting}
            >
              Fermer
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={runAdapt}
              disabled={
                isAdapting ||
                (!adaptPrompt.trim() &&
                  stagingFraming.length === 0 &&
                  !stagingFirstSpeaker)
              }
            >
              {isAdapting ? (
                <Spinner className="mr-1 size-3.5" />
              ) : (
                <Wand2 className="mr-1 size-3.5" />
              )}
              {adaptProposal ? 'Régénérer' : 'Adapter'}
              <ActionCostHint feature="adapt_scene" />
            </Button>
          </div>

          {adaptProposal && (
            <div className="mt-3 space-y-3 rounded-md border border-primary/30 bg-primary/5 p-3">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-primary">
                  Proposition de l'IA — relis et modifie avant d'appliquer
                </p>
                <span className="text-[10px] uppercase tracking-wide text-muted-foreground">
                  pas encore appliquée
                </span>
              </div>

              <div className="space-y-1">
                <Label htmlFor="proposal-action" className="text-[11px]">
                  Action proposée
                </Label>
                <MentionTextarea
                  id="proposal-action"
                  value={adaptProposal.action}
                  onChange={(v) =>
                    setAdaptProposal((p) => (p ? { ...p, action: v } : p))
                  }
                  options={mentionOptions}
                  rows={4}
                  className="text-xs"
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor="proposal-dialogue" className="text-[11px]">
                  Dialogue proposé
                </Label>
                <MentionTextarea
                  id="proposal-dialogue"
                  value={adaptProposal.dialogue}
                  onChange={(v) =>
                    setAdaptProposal((p) => (p ? { ...p, dialogue: v } : p))
                  }
                  options={mentionOptions}
                  rows={4}
                  className="font-mono text-xs"
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor="proposal-action-plan" className="text-[11px]">
                  Plan d'action proposé
                </Label>
                <MentionTextarea
                  id="proposal-action-plan"
                  value={adaptProposal.actionPlan}
                  onChange={(v) =>
                    setAdaptProposal((p) => (p ? { ...p, actionPlan: v } : p))
                  }
                  options={mentionOptions}
                  rows={3}
                  className="text-xs"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label htmlFor="proposal-opening-beat" className="text-[11px]">
                    Beat d'ouverture (s)
                  </Label>
                  <input
                    id="proposal-opening-beat"
                    type="number"
                    min={0}
                    max={2}
                    step={0.1}
                    value={adaptProposal.openingBeatSeconds}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      setAdaptProposal((p) =>
                        p
                          ? {
                              ...p,
                              openingBeatSeconds: Number.isFinite(v) ? v : 0,
                            }
                          : p,
                      );
                    }}
                    className="h-8 w-full rounded-md border bg-background px-2 text-xs"
                  />
                  <p className="text-[10px] text-muted-foreground">
                    Silence avant la 1re réplique. 0 = enchaîne direct.
                  </p>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="proposal-closing-beat" className="text-[11px]">
                    Beat de fin (s)
                  </Label>
                  <input
                    id="proposal-closing-beat"
                    type="number"
                    min={0}
                    max={2}
                    step={0.1}
                    value={adaptProposal.closingBeatSeconds}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      setAdaptProposal((p) =>
                        p
                          ? {
                              ...p,
                              closingBeatSeconds: Number.isFinite(v) ? v : 0,
                            }
                          : p,
                      );
                    }}
                    className="h-8 w-full rounded-md border bg-background px-2 text-xs"
                  />
                  <p className="text-[10px] text-muted-foreground">
                    Silence après la dernière réplique. Évite la coupe sèche.
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setAdaptProposal(null)}
                  disabled={isAdapting}
                >
                  Rejeter la proposition
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={applyAdaptProposal}
                  disabled={isAdapting}
                >
                  Appliquer
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      <div className="mt-3 grid gap-4 md:grid-cols-[1fr_1fr_280px]">
        {/* Action */}
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <CardTitle className="flex items-center gap-2 text-base">
                <Layers className="size-4 text-primary" /> Action
              </CardTitle>
            </div>
            <p className="text-xs text-muted-foreground">
              Ce qui se passe à l'écran. Tape <code>@</code> pour mentionner
              un perso ou un lieu.
            </p>
          </CardHeader>
          <CardContent className="space-y-3">
            <MentionTextarea
              ref={actionRef}
              value={action}
              onChange={setAction}
              options={mentionOptions}
              onFocus={() => setActiveField('action')}
              rows={10}
              placeholder="@Marie entre dans le @Café du coin.
Elle s'assoit face à @Paul.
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
            <div className="flex items-start justify-between gap-2">
              <div>
                <CardTitle className="flex items-center gap-2 text-base">
                  <ListOrdered className="size-4 text-primary" /> Dialogue
                </CardTitle>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Une réplique par ligne. Format :{' '}
                  <code>Nom — réplique</code>.
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={generateDialogue}
                disabled={
                  isGeneratingDialogue || isEnriching || isSequencing
                }
                title="Générer le dialogue depuis l'action et le cast"
              >
                {isGeneratingDialogue ? (
                  <Spinner className="mr-1 size-3.5" />
                ) : (
                  <MessageCircle className="mr-1 size-3.5" />
                )}
                Générer
                <ActionCostHint feature="generate_dialogue" />
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            <MentionTextarea
              ref={dialogueRef}
              value={dialogue}
              onChange={setDialogue}
              options={mentionOptions}
              onFocus={() => setActiveField('dialogue')}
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

        {/* Library — sticky right column */}
        <LibraryPanel
          projectId={view.projectId}
          characters={view.characters}
          locations={view.locations}
          activeField={activeField}
          onInsert={insertMentionFromLibrary}
        />
      </div>

      {/* AI helpers */}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="secondary"
          onClick={enrich}
          disabled={isEnriching || isSequencing || isAdapting}
        >
          {isEnriching ? (
            <Spinner className="mr-1 size-4" />
          ) : (
            <Sparkles className="mr-1 size-4" />
          )}
          Enrichir au style « {style.label} »
          <ActionCostHint feature="enrich_scene" />
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={sequence}
          disabled={isEnriching || isSequencing || isAdapting}
        >
          {isSequencing ? (
            <Spinner className="mr-1 size-4" />
          ) : (
            <ListOrdered className="mr-1 size-4" />
          )}
          Mode réalisateur (découper en plans)
          <ActionCostHint feature="sequence_scene" />
        </Button>
        {style.tagline && !adaptOpen && (
          <span className="ml-auto text-[11px] text-muted-foreground">
            {style.tagline}
          </span>
        )}
      </div>

      {/* Phase 1 — start + end keyframes side by side. Both feed Kling
          (start_image / image_tail) so it interpolates between them. */}
      <div className="mt-4 grid gap-3 lg:grid-cols-2">
        <SceneImagePanel
          sceneId={view.scene.id}
          projectId={view.projectId}
          frame="start"
          initialImage={view.startImage}
          missingReferences={detectMissingReferences(
            action,
            dialogue,
            view.characters,
            view.locations,
          )}
          previousVideoUrl={prevScene?.videoUrl ?? null}
          previousVideoTrimEnd={prevScene?.videoTrimEnd ?? null}
          mentionOptions={mentionOptions}
          onBeforeGenerate={flushBeforeGenerate}
        />
        <SceneImagePanel
          sceneId={view.scene.id}
          projectId={view.projectId}
          frame="end"
          initialImage={view.endImage}
          missingReferences={detectMissingReferences(
            action,
            dialogue,
            view.characters,
            view.locations,
          )}
          mentionOptions={mentionOptions}
          onBeforeGenerate={flushBeforeGenerate}
        />
      </div>

      {/* Phase 2 — animated video interpolating start → end via Kling. */}
      <div className="mt-4">
        <SceneVideoPanel
          sceneId={view.scene.id}
          projectId={view.projectId}
          startImageUrl={view.startImage.selectedUrl}
          endImageUrl={view.endImage.selectedUrl}
          actionPlan={actionPlan}
          onActionPlanChange={setActionPlan}
          initialActionPlan={view.scene.actionPlan}
          openingBeatSeconds={openingBeat}
          onOpeningBeatChange={setOpeningBeat}
          closingBeatSeconds={closingBeat}
          onClosingBeatChange={setClosingBeat}
          initialOpeningBeatSeconds={view.scene.openingBeatSeconds}
          initialClosingBeatSeconds={view.scene.closingBeatSeconds}
          initialVideo={view.video}
          action={action}
          dialogue={dialogue}
          styleId={view.projectStyle}
          mentionOptions={mentionOptions}
          compiledAction={omni.compiled.action}
          compiledActionPlan={omni.compiled.actionPlan}
          previousSceneId={prevScene?.id ?? null}
          initialVideoGenerations={view.videoGenerations}
        />
      </div>

      {/* Live Omni-compatible prompt */}
      <div className="mt-4">
        <OmniPromptPanel result={omni} />
      </div>

      {/* Director-mode shot list */}
      {beats && beats.length > 0 && (
        <Card className="mt-4">
          <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0 pb-3">
            <div>
              <CardTitle className="text-sm">
                Shot list proposée par l'IA
              </CardTitle>
              <p className="text-xs text-muted-foreground">
                {beats.length} plan(s) — l'IA a choisi le cadrage et les
                personnages dans le cadre selon les conventions du cinéma.
              </p>
            </div>
            <Button type="button" size="sm" onClick={applyBeats}>
              Appliquer à la scène
            </Button>
          </CardHeader>
          <CardContent className="space-y-2">
            {beats.map((b, i) => {
              const plan = shotPlanByTag(b.shotPlan);
              const Icon = plan?.icon;
              return (
                <div
                  key={`beat-${i}`}
                  className="rounded-md border bg-muted/10 p-3 text-xs"
                >
                  <div className="mb-2 flex flex-wrap items-center gap-1.5">
                    <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-primary">
                      Plan {i + 1}
                    </span>
                    {plan && (
                      <span className="inline-flex items-center gap-1 rounded border bg-background px-1.5 py-0.5 text-[10px] font-medium">
                        {Icon && <Icon className="size-3" />}
                        <span className="font-mono opacity-60">{plan.tag}</span>
                        {plan.label}
                      </span>
                    )}
                    {b.subjects.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {b.subjects.map((s) => (
                          <span
                            key={`${i}-${s}`}
                            className="rounded bg-muted px-1.5 py-0.5 text-[10px]"
                          >
                            @{s}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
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
                      <p className={cn(!b.dialogue && 'text-muted-foreground')}>
                        {b.dialogue || '(silence)'}
                      </p>
                    </div>
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>
      )}
      </div>
    </div>
  );
}

/**
 * Returns the names of catalog assets mentioned in the scene that don't have
 * a reference photo yet. The Phase 1 generator (and any downstream Kling
 * call) needs at least one ref per mentioned character to keep identity
 * stable, so we surface this gap to the user before they pay for a render.
 */
function detectMissingReferences(
  action: string,
  dialogue: string,
  characters: Array<{ name: string; imageUrl: string | null }>,
  locations: Array<{ name: string; imageUrl: string | null }>,
): Array<{ kind: 'character' | 'location'; name: string }> {
  const haystack = `${action}\n${dialogue}`.toLowerCase();
  const missing: Array<{ kind: 'character' | 'location'; name: string }> = [];
  for (const c of characters) {
    if (!c.imageUrl && haystack.includes(c.name.toLowerCase())) {
      missing.push({ kind: 'character', name: c.name });
    }
  }
  for (const l of locations) {
    if (!l.imageUrl && haystack.includes(l.name.toLowerCase())) {
      missing.push({ kind: 'location', name: l.name });
    }
  }
  return missing;
}
