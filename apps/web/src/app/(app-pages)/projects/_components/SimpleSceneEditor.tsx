'use client';

import './scene-editor.css';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Spinner } from '@/components/ui/spinner';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

import {
  adaptSceneAction,
  generateDialogueAction,
  updateSceneAction,
  type SceneEditView,
} from '@/data/user/scenes';
import { cn } from '@/lib/utils';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Film,
  Image as ImageIcon,
  Layers,
  ListOrdered,
  MessageCircle,
  Save,
  Wand2,
} from 'lucide-react';
import Link from 'next/link';
import { useMemo, useRef, useState, useTransition } from 'react';
import { toast } from 'sonner';
import { compileSceneToOmni } from '../_domain/omni-compiler';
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


interface SimpleSceneEditorProps {
  view: SceneEditView;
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


  const appendActionPreset = (text: string) => {
    setAction((prev) => (prev.trim() ? `${prev.trim()}\n${text}` : text));
  };

  return (
    <div className="se-page mx-auto flex max-w-7xl gap-4 p-6">
      {view.episodeScenes.length > 0 && (
        <SceneNavSidebar
          projectId={view.projectId}
          episodeTitle={view.episodeTitle}
          scenes={view.episodeScenes}
          activeSceneId={view.scene.id}
        />
      )}
      <div className="min-w-0 flex-1">
      {/* Header */}
      <header className="se-header mb-5">
        {/* Breadcrumb row */}
        <div className="mb-3 flex items-center justify-between gap-3">
          <div className="se-breadcrumb">
            <Link href={`/projects/${view.projectId}`} className="inline-flex items-center gap-1 rounded-md px-2 py-1 transition hover:bg-white/5">
              <ArrowLeft className="size-3.5" />
              <span>Projet</span>
            </Link>
            {view.episodeTitle && (
              <>
                <span className="se-breadcrumb-sep">/</span>
                <span className="truncate max-w-[120px]">{view.episodeTitle}</span>
                <span className="se-breadcrumb-sep">·</span>
                <span className="se-scene-badge">
                  <Film className="size-3" />
                  {style.label}
                </span>
              </>
            )}
          </div>

          {/* Save button — gradient + glow when dirty */}
          <Button
            onClick={save}
            disabled={!dirty || isSaving}
            className={cn('se-save-btn', dirty && !isSaving && 'se-dirty')}
          >
            {isSaving ? (
              <Spinner className="mr-1.5 size-4" />
            ) : (
              <Save className="mr-1.5 size-4" />
            )}
            Enregistrer
          </Button>
        </div>

        {/* Title + Navigation */}
        <div className="flex items-center gap-3">
          {/* Prev / next scene navigation */}
          <div className="flex items-center gap-1.5">
            {prevScene ? (
              <Link
                href={`/projects/${view.projectId}/scenes/${prevScene.id}`}
                title={`Précédente : ${prevScene.title}`}
              >
                <Button variant="outline" size="icon" className="se-nav-btn size-8">
                  <ChevronLeft className="size-4" />
                </Button>
              </Link>
            ) : (
              <Button variant="outline" size="icon" className="se-nav-btn size-8" disabled>
                <ChevronLeft className="size-4" />
              </Button>
            )}
            {totalScenes > 1 && currentSceneIndex >= 0 && (
              <span className="se-scene-badge">
                {currentSceneIndex + 1}/{totalScenes}
              </span>
            )}
            {nextScene ? (
              <Link
                href={`/projects/${view.projectId}/scenes/${nextScene.id}`}
                title={`Suivante : ${nextScene.title}`}
              >
                <Button variant="outline" size="icon" className="se-nav-btn size-8">
                  <ChevronRight className="size-4" />
                </Button>
              </Link>
            ) : (
              <Button variant="outline" size="icon" className="se-nav-btn size-8" disabled>
                <ChevronRight className="size-4" />
              </Button>
            )}
          </div>

          {/* Title */}
          <div className="min-w-0 flex-1">
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Titre de la scène"
              className="se-title-input"
            />
          </div>
        </div>
      </header>

      {/* Adapter trigger — placed before action / dialogue cards because it's
          the action that re-orchestrates everything below. The actual panel
          is rendered further down (just under the AI helpers row) so the
          page doesn't jump on toggle. */}
      <div className="se-actions-row mt-3">
        <Button
          type="button"
          variant="outline"
          onClick={() => setAdaptOpen((v) => !v)}
          disabled={isAdapting}
          className="se-adapt-trigger"
          data-active={adaptOpen}
          title="Réécrit action + dialogue + plan caméra de façon cohérente, à partir d'une mise en situation et d'une instruction libre."
        >
          {isAdapting ? (
            <Spinner className="mr-1.5 size-4" />
          ) : (
            <Wand2 className="se-wand-icon mr-1.5 size-4" />
          )}
          Adapter avec un prompt
          {(stagingFraming.length > 0 || stagingFirstSpeaker || adaptPrompt.trim()) && (
            <span className="se-active-badge ml-2">
              actif
            </span>
          )}
        </Button>
      </div>
      {adaptOpen && (
        <div className="se-adapt-panel mt-2" data-adapt-panel>
          {/* Mini-résumé de la scène précédente */}
          {prevScene?.lastSpeaker && (
            <div className="se-prev-scene-callout mb-4">
              <span className="text-muted-foreground">
                Scène précédente — dernier à parler :{' '}
              </span>
              <strong className="text-foreground">@{prevScene.lastSpeaker}</strong>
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
            <div className="rounded-lg border border-white/5 bg-white/[0.02] p-3">
              <p className="se-section-label mb-2">
                Mise en situation
              </p>
              <div className="flex flex-wrap gap-4">
                <div className="flex flex-col gap-1.5">
                  <span className="text-[11px] font-medium text-muted-foreground">
                    Cadré(s) au démarrage
                  </span>
                  <div className="flex flex-wrap gap-1.5">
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
                          className="se-chip"
                          data-selected={active}
                        >
                          @{c.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div className="flex flex-col gap-1.5">
                  <span className="text-[11px] font-medium text-muted-foreground">
                    Premier à parler / réagir
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => setStagingFirstSpeaker(null)}
                      className="se-chip"
                      data-selected={stagingFirstSpeaker === null}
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
                          className="se-chip"
                          data-selected={active}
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
            className="se-textarea mt-1.5 text-sm"
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                e.preventDefault();
                void runAdapt();
              }
            }}
          />
          <div className="mt-3 flex items-center justify-end gap-2">
            <span className="se-kbd mr-auto">
              ⌘/Ctrl + Entrée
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
            <div className="se-proposal mt-4 space-y-3">
              <div className="se-proposal-header">
                <p className="se-proposal-title">
                  <Wand2 className="size-3.5" />
                  Proposition de l'IA — relis et modifie avant d'appliquer
                </p>
                <span className="se-proposal-badge">
                  brouillon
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
                  className="se-textarea text-xs"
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
                  className="se-textarea font-mono text-xs"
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
                  className="se-textarea text-xs"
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

      <div className="mt-4 flex flex-col gap-8">
        {/* Section Haut: Script (Action + Dialogue) */}
        <div className="grid lg:grid-cols-2 gap-6 items-stretch">
          <div className="se-content-card">
            <div className="se-content-card-header">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <span className="se-icon-badge se-icon-badge--action">
                    <Layers className="size-3.5" />
                  </span>
                  <div>
                    <h3 className="text-sm font-semibold">Action</h3>
                    <p className="text-[11px] text-muted-foreground">
                      Ce qui se passe à l'écran
                    </p>
                  </div>
                </div>
                <span className={cn('se-status-dot', action.trim() && 'se-status-dot--active')} title={action.trim() ? 'Contenu renseigné' : 'Vide'} />
              </div>
            </div>
            <div className="se-content-card-body">
              <MentionTextarea
                ref={actionRef}
                value={action}
                onChange={setAction}
                options={mentionOptions}
                onFocus={() => setActiveField('action')}
                rows={12}
                placeholder="@Marie entre dans le @Café du coin.
Elle s'assoit face à @Paul.
Paul lève les yeux de son livre."
                className="se-textarea font-mono text-sm"
              />
            </div>
          </div>

          <div className="se-content-card flex-1">
            <div className="se-content-card-header">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span className="se-icon-badge se-icon-badge--dialogue">
                    <ListOrdered className="size-3.5" />
                  </span>
                  <div>
                    <h3 className="text-sm font-semibold">Dialogue</h3>
                    <p className="text-[11px] text-muted-foreground">
                      Une réplique par ligne · <code className="text-[10px]">Nom — réplique</code>
                    </p>
                  </div>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={generateDialogue}
                  disabled={isGeneratingDialogue}
                  className="se-generate-btn"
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
            </div>
            <div className="se-content-card-body flex-1">
              <MentionTextarea
                ref={dialogueRef}
                value={dialogue}
                onChange={setDialogue}
                options={mentionOptions}
                onFocus={() => setActiveField('dialogue')}
                rows={12}
                placeholder={'Marie — Tu es là ?\nPaul — Depuis 20 minutes.'}
                className="se-textarea font-mono text-sm h-full"
              />
            </div>
          </div>
        </div>

        {/* Section Bas: Médias & Génération avec Onglets */}
        <div className="w-full flex flex-col gap-6">
          <Tabs defaultValue="images" className="w-full">
            <TabsList className="grid w-full grid-cols-4 bg-black/40 border border-white/5 backdrop-blur-sm rounded-lg p-1">
              <TabsTrigger value="images" className="text-xs rounded-md data-[state=active]:bg-primary/20 data-[state=active]:text-primary transition-all gap-2">
                <ImageIcon className="size-3.5" /> <span className="hidden sm:inline">Images Clés</span>
              </TabsTrigger>
              <TabsTrigger value="video" className="text-xs rounded-md data-[state=active]:bg-primary/20 data-[state=active]:text-primary transition-all gap-2">
                <Film className="size-3.5" /> <span className="hidden sm:inline">Vidéo</span>
              </TabsTrigger>
              <TabsTrigger value="library" className="text-xs rounded-md data-[state=active]:bg-primary/20 data-[state=active]:text-primary transition-all gap-2">
                <Layers className="size-3.5" /> <span className="hidden sm:inline">Bibliothèque</span>
              </TabsTrigger>
              <TabsTrigger value="omni" className="text-xs rounded-md data-[state=active]:bg-primary/20 data-[state=active]:text-primary transition-all gap-2">
                <Wand2 className="size-3.5" /> <span className="hidden sm:inline">Omni Prompt</span>
              </TabsTrigger>
            </TabsList>

            <TabsContent value="images" className="mt-4 focus-visible:outline-none">
              <div className="flex flex-col gap-6">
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
            </TabsContent>

            <TabsContent value="video" className="mt-4 focus-visible:outline-none">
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
            </TabsContent>

            <TabsContent value="library" className="mt-4 focus-visible:outline-none">
              <LibraryPanel
                projectId={view.projectId}
                characters={view.characters}
                locations={view.locations}
                activeField={activeField}
                onInsert={insertMentionFromLibrary}
              />
            </TabsContent>

            <TabsContent value="omni" className="mt-4 focus-visible:outline-none">
              <OmniPromptPanel result={omni} />
            </TabsContent>
          </Tabs>
        </div>
      </div>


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
