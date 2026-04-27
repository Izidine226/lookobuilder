'use client';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Spinner } from '@/components/ui/spinner';
import {
  animateSceneAction,
  generateActionPlanAction,
  pollSceneVideoAction,
  splitSceneAction,
  updateSceneAction,
  type SceneEditViewVideoState,
} from '@/data/user/scenes';
import { Label } from '@/components/ui/label';
import Image from 'next/image';
import { MentionTextarea, type MentionOption } from './MentionTextarea';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import {
  AlertCircle,
  Captions,
  ChevronDown,
  ChevronUp,
  Film,
  Mic,
  Play,
  RefreshCw,
  Scissors,
  Sparkles,
  Square,
  Wand2,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { estimateDialogueDuration } from '../_domain/dialogue-duration';
import {
  findSplitPoint,
  SYLLABLE_BUDGET,
} from '../_domain/dialogue-split';
import { buildDialogueTimeline } from '../_domain/dialogue-timeline';
import { renderSrt, renderVtt } from '../_domain/timeline-to-subtitles';

interface SceneVideoPanelProps {
  sceneId: string;
  projectId: string;
  /** Selected start-frame URL (Kling `image`). Null until the user picks one. */
  startImageUrl: string | null;
  /** Selected end-frame URL (Kling `image_tail`). Null until the user picks one. */
  endImageUrl: string | null;
  /** Persisted camera plan — the user's free-text motion brief. */
  /** Controlled camera-plan value — owned by the editor so the live Omni
   *  preview reflects every keystroke. Initial value comes from the loader. */
  actionPlan: string;
  onActionPlanChange: (next: string) => void;
  initialActionPlan: string;
  initialVideo: SceneEditViewVideoState;
  /** Live action text — feeds the camera-plan generator alongside dialogue. */
  action: string;
  /** Live dialogue text. Used to auto-suggest a video duration that fits. */
  dialogue: string;
  /** Project style id, propagated to the LLM helpers. */
  styleId: string;
  /** Project catalog (characters + locations) for @-mention autocomplete. */
  mentionOptions: MentionOption[];
  /** Live-compiled action (omni: @names → element_N, shot tags expanded).
   *  Shown in the brief preview so the user sees what Kling actually receives. */
  compiledAction: string;
  /** Live-compiled camera plan, same Omni rules applied. */
  compiledActionPlan: string;
  /** Previous scene id, when one exists — fed to the plan generator as
   *  continuity context so the bridge between cuts can be fixed. */
  previousSceneId?: string | null;
}

const KLING_DURATIONS = [5, 10, 15] as const;
type KlingDuration = (typeof KLING_DURATIONS)[number];

const POLL_INTERVAL_MS = 6_000;

/**
 * Phase 2 — animate the validated keyframe via the AI registry's video
 * provider (Kling by default). Mirrors the existing ShotAnimationPanel
 * pattern (storyboards) but operates on a Scene row instead of a Shot.
 *
 * UX :
 *   - Disabled until Phase 1 has selected an image.
 *   - Shows queued / processing badges with a spinner while polling.
 *   - Switches to a <video> player as soon as status flips to 'ready'.
 *   - Surfaces provider error verbatim (no GEMINI_API_KEY style obfuscation).
 */
export function SceneVideoPanel({
  sceneId,
  projectId,
  startImageUrl,
  endImageUrl,
  actionPlan,
  onActionPlanChange,
  initialActionPlan,
  initialVideo,
  action,
  dialogue,
  styleId,
  mentionOptions,
  compiledAction,
  compiledActionPlan,
  previousSceneId = null,
}: SceneVideoPanelProps) {
  const [briefOpen, setBriefOpen] = useState(false);
  const [isGeneratingPlan, setIsGeneratingPlan] = useState(false);
  const [adaptPlanOpen, setAdaptPlanOpen] = useState(false);
  const [adaptPlanPrompt, setAdaptPlanPrompt] = useState('');

  const generatePlan = async (opts: { userPrompt?: string } = {}) => {
    if (!action.trim() && !dialogue.trim()) {
      toast.error('Écris au moins l\'action ou un dialogue avant.');
      return;
    }
    setIsGeneratingPlan(true);
    try {
      const cast = mentionOptions
        .filter((m) => m.kind === 'character')
        .map((m) => m.name);
      const res = await generateActionPlanAction({
        action,
        dialogue,
        cast,
        currentPlan: actionPlan,
        styleId,
        userPrompt: opts.userPrompt,
        previousSceneId: previousSceneId ?? undefined,
      });
      if (res?.serverError) {
        toast.error(res.serverError);
        return;
      }
      const plan = res?.data?.actionPlan?.trim();
      if (!plan) return;
      onActionPlanChange(plan);
      // Persist immediately so the live Omni preview + future page loads
      // see the new plan without waiting for the next blur.
      try {
        await updateSceneAction({
          id: sceneId,
          projectId,
          actionPlan: plan,
        });
      } catch {
        // Non-fatal — value is in state, will persist on next blur.
      }
      toast.success(
        actionPlan.trim() ? 'Plan régénéré' : 'Plan d\'action généré',
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Échec');
    } finally {
      setIsGeneratingPlan(false);
    }
  };
  const [video, setVideo] = useState(initialVideo);
  const [submitting, setSubmitting] = useState(false);
  // Start frame is mandatory; end frame is optional (Kling animates from
  // the start alone when no tail image is provided).
  const hasStartFrame = Boolean(startImageUrl);

  // Estimate how long the dialogue takes to speak so the user picks a
  // matching Kling duration. Recomputed on every keystroke upstream.
  const estimate = useMemo(
    () => estimateDialogueDuration(dialogue ?? ''),
    [dialogue],
  );
  const [duration, setDuration] = useState<KlingDuration>(
    KLING_DURATIONS.includes(estimate.recommendedSeconds as KlingDuration)
      ? (estimate.recommendedSeconds as KlingDuration)
      : 10,
  );

  // If the dialogue grows past the picked duration, bump the picker to the
  // recommended one — but only if the user hadn't manually overridden.
  // Heuristic: keep manual override sticky once the user clicks a different
  // duration. We track that via a ref-like state.
  const [manualOverride, setManualOverride] = useState(false);
  useEffect(() => {
    if (manualOverride) return;
    const reco = estimate.recommendedSeconds as KlingDuration;
    if (KLING_DURATIONS.includes(reco) && reco !== duration) {
      setDuration(reco);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [estimate.recommendedSeconds, manualOverride]);

  const dialogueOverflows = estimate.estimatedSeconds > duration;
  // Hard overflow: the dialogue can't fit in the LARGEST Kling duration
  // (15s). The "Découper la scène" button shows up only in that case —
  // splitting a scene that fits within 15s is unnecessary noise.
  const wontFitMax = estimate.syllables > SYLLABLE_BUDGET[15];
  const splitPreview = useMemo(
    () => (wontFitMax ? findSplitPoint(dialogue ?? '', SYLLABLE_BUDGET[15]) : null),
    [dialogue, wontFitMax],
  );

  const router = useRouter();
  const [isSplitting, setIsSplitting] = useState(false);
  const splitScene = async () => {
    if (!splitPreview) return;
    if (
      !confirm(
        `Découper la scène ?\n\n` +
          `• Cette scène : ${splitPreview.firstLines.length} ligne(s), ${splitPreview.firstSyllables} syllabes\n` +
          `• Nouvelle scène : ${splitPreview.rest.length} ligne(s), ${splitPreview.restSyllables} syllabes\n\n` +
          `La nouvelle scène apparaîtra juste après celle-ci dans l'épisode.`,
      )
    ) {
      return;
    }
    setIsSplitting(true);
    try {
      const res = await splitSceneAction({ sceneId });
      if (res?.serverError) {
        toast.error(res.serverError);
        return;
      }
      toast.success('Scène découpée. Nouvelle scène créée.');
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Échec');
    } finally {
      setIsSplitting(false);
    }
  };

  // Browser-side TTS preview. We use the native speechSynthesis API to
  // actually SPEAK the dialogue and time it. No API call, no cost — just
  // a real measurement using whatever French voice the OS exposes.
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [measuredSeconds, setMeasuredSeconds] = useState<number | null>(null);
  useEffect(() => () => speechSynthesis?.cancel(), []);

  const previewSpeech = () => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      toast.error('Synthèse vocale non disponible dans ce navigateur.');
      return;
    }
    if (isSpeaking) {
      speechSynthesis.cancel();
      setIsSpeaking(false);
      return;
    }
    // Strip "Speaker — " prefixes so the voice doesn't read names.
    const text = (dialogue ?? '')
      .split('\n')
      .map((l) => l.trim().replace(/^[^—–\-]+?\s*[—–\-]\s*/, ''))
      .filter(Boolean)
      .join('. ');
    if (!text) {
      toast.error('Aucun dialogue à lire.');
      return;
    }
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = 'fr-FR';
    utter.rate = 1.0;
    const startedAt = performance.now();
    utter.onstart = () => setIsSpeaking(true);
    utter.onend = () => {
      setIsSpeaking(false);
      const elapsed = (performance.now() - startedAt) / 1000;
      setMeasuredSeconds(Math.round(elapsed * 10) / 10);
    };
    utter.onerror = () => {
      setIsSpeaking(false);
      toast.error('Lecture interrompue.');
    };
    speechSynthesis.cancel();
    speechSynthesis.speak(utter);
  };

  const isPolling =
    video.status === 'queued' || video.status === 'processing';
  const pollTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Polling loop — kicks off automatically when status transitions to a
  // pending state, and stops as soon as the job settles or errors.
  useEffect(() => {
    if (!isPolling) {
      if (pollTimer.current) {
        clearTimeout(pollTimer.current);
        pollTimer.current = null;
      }
      return;
    }
    let cancelled = false;
    const tick = async () => {
      if (cancelled) return;
      try {
        const res = await pollSceneVideoAction({ sceneId });
        if (cancelled) return;
        if (res?.data) {
          setVideo((prev) => ({
            ...prev,
            status: res.data.status,
            url: res.data.videoUrl ?? prev.url,
            jobId: res.data.jobId ?? prev.jobId,
          }));
        }
      } catch (err) {
        if (!cancelled) {
          setVideo((prev) => ({
            ...prev,
            status: 'error',
            error: err instanceof Error ? err.message : 'Polling échoué',
          }));
        }
      }
      if (!cancelled && pollTimer.current !== null) {
        pollTimer.current = setTimeout(tick, POLL_INTERVAL_MS);
      }
    };
    pollTimer.current = setTimeout(tick, POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      if (pollTimer.current) clearTimeout(pollTimer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPolling, sceneId]);

  const animate = async () => {
    if (!hasStartFrame) {
      toast.error(
        'Sélectionne au moins une image de départ avant d\'animer.',
      );
      return;
    }
    // Persist the camera plan before submitting so a refresh / retry sees
    // the same brief Kling will see.
    if (actionPlan !== initialActionPlan) {
      try {
        await updateSceneAction({ id: sceneId, projectId, actionPlan });
      } catch {
        // Non-fatal — the animate call itself will still use the in-memory
        // value via the next refresh; we don't block on persistence.
      }
    }
    setSubmitting(true);
    setVideo((prev) => ({ ...prev, status: 'queued', error: null, url: null }));
    try {
      const res = await animateSceneAction({
        sceneId,
        durationSeconds: duration,
        aspectRatio: '9:16',
      });
      if (res?.serverError) {
        setVideo((prev) => ({
          ...prev,
          status: 'error',
          error: res.serverError ?? 'Erreur',
        }));
        toast.error(res.serverError);
        return;
      }
      if (res?.data) {
        setVideo((prev) => ({
          ...prev,
          status: res.data.status,
          provider: res.data.provider ?? prev.provider,
          jobId: res.data.jobId ?? null,
          url: res.data.videoUrl ?? null,
        }));
        if (res.data.status === 'ready') {
          toast.success('Vidéo prête');
        } else {
          toast.success(
            'Animation lancée — la vidéo arrive dans ~1 min.',
          );
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Échec';
      setVideo((prev) => ({ ...prev, status: 'error', error: msg }));
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2 text-sm">
              <Film className="size-4 text-primary" /> Vidéo de la scène
            </CardTitle>
            <p className="text-[11px] text-muted-foreground">
              Phase 2 : Kling interpole entre l'image de départ et l'image
              d'arrivée en suivant ton plan d'action. Le décor et les
              personnages restent fidèles.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <DurationPicker
              value={duration}
              estimatedSeconds={estimate.estimatedSeconds}
              onChange={(d) => {
                setDuration(d);
                setManualOverride(true);
              }}
              disabled={submitting || isPolling}
            />
            <StatusBadge status={video.status} />
            <Button
              type="button"
              size="sm"
              variant={video.url ? 'outline' : 'default'}
              onClick={animate}
              disabled={!hasStartFrame || submitting || isPolling}
            >
              {submitting || isPolling ? (
                <Spinner className="mr-1 size-3.5" />
              ) : video.url ? (
                <RefreshCw className="mr-1 size-3.5" />
              ) : (
                <Play className="mr-1 size-3.5" />
              )}
              {video.url ? 'Re-animer' : 'Animer'}
            </Button>
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-3">
        {!hasStartFrame && (
          <p className="rounded-md border border-dashed bg-muted/10 px-3 py-2 text-xs text-muted-foreground">
            Génère et sélectionne au moins une <strong>image de départ</strong>{' '}
            ci-dessus avant de lancer la vidéo. L'image d'arrivée est optionnelle —
            quand elle est présente, Kling interpole entre les deux.
          </p>
        )}

        {/* Frame previews + camera plan textarea. The plan is persisted on
            the scene; Kling reads it as the motion brief between start→end. */}
        <div className="grid gap-3 sm:grid-cols-[auto_1fr]">
          <div className="flex gap-2">
            <FrameThumb url={startImageUrl} label="Départ" />
            <FrameThumb url={endImageUrl} label="Arrivée" />
          </div>
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <Label
                htmlFor="scene-action-plan"
                className="flex items-center gap-1.5 text-xs"
              >
                <Film className="size-3 text-primary" /> Plan d'action (caméra)
              </Label>
              <div className="flex items-center gap-1.5">
                {previousSceneId && actionPlan.trim() && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setAdaptPlanOpen((v) => !v)}
                    disabled={isGeneratingPlan}
                    className="h-7"
                    title="Adapter le plan en tenant compte de la scène précédente. Tu précises l'incohérence à corriger."
                  >
                    <Wand2 className="mr-1 size-3" />
                    Adapter
                  </Button>
                )}
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => generatePlan()}
                  disabled={isGeneratingPlan}
                  className="h-7"
                  title={
                    actionPlan.trim()
                      ? 'Régénère le plan en tenant compte de tes notes / incohérences déjà saisies'
                      : 'Génère un plan caméra à partir de l\'action et du dialogue'
                  }
                >
                  {isGeneratingPlan ? (
                    <Spinner className="mr-1 size-3" />
                  ) : (
                    <Wand2 className="mr-1 size-3" />
                  )}
                  {actionPlan.trim() ? 'Régénérer' : 'Générer le plan'}
                </Button>
              </div>
            </div>

            {adaptPlanOpen && previousSceneId && (
              <div className="rounded-md border bg-muted/10 p-2">
                <Label
                  htmlFor="adapt-plan-prompt"
                  className="flex items-center gap-1.5 text-[11px]"
                >
                  Instruction pour adapter le plan
                  <span className="rounded bg-primary/15 px-1 text-[10px] text-primary">
                    contexte : scène précédente
                  </span>
                </Label>
                <Textarea
                  id="adapt-plan-prompt"
                  value={adaptPlanPrompt}
                  onChange={(e) => setAdaptPlanPrompt(e.target.value)}
                  rows={2}
                  className="mt-1 text-xs"
                  placeholder={'Ex : "garde l\'ouverture sur @Ibrahim, le contre-champ doit être plus serré", "le dialogue commence par @Zachary qui regarde @Ibrahim"…'}
                  onKeyDown={(e) => {
                    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                      e.preventDefault();
                      void generatePlan({ userPrompt: adaptPlanPrompt }).then(
                        () => {
                          setAdaptPlanOpen(false);
                          setAdaptPlanPrompt('');
                        },
                      );
                    }
                  }}
                />
                <div className="mt-1.5 flex items-center justify-end gap-1.5">
                  <span className="mr-auto text-[10px] text-muted-foreground">
                    ⌘/Ctrl + Entrée
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setAdaptPlanOpen(false);
                      setAdaptPlanPrompt('');
                    }}
                    disabled={isGeneratingPlan}
                    className="h-6 text-[11px]"
                  >
                    Annuler
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() =>
                      generatePlan({ userPrompt: adaptPlanPrompt }).then(() => {
                        setAdaptPlanOpen(false);
                        setAdaptPlanPrompt('');
                      })
                    }
                    disabled={isGeneratingPlan || !adaptPlanPrompt.trim()}
                    className="h-6 text-[11px]"
                  >
                    {isGeneratingPlan ? (
                      <Spinner className="mr-1 size-3" />
                    ) : null}
                    Adapter
                  </Button>
                </div>
              </div>
            )}
            <MentionTextarea
              id="scene-action-plan"
              value={actionPlan}
              onChange={onActionPlanChange}
              options={mentionOptions}
              onBlur={() => {
                if (actionPlan === initialActionPlan) return;
                void updateSceneAction({
                  id: sceneId,
                  projectId,
                  actionPlan,
                });
              }}
              rows={3}
              placeholder={`Ex : gros plan sur le portefeuille, puis remontée sur le visage de @Marie, contre-champ sur @Paul qui réagit`}
              className="text-xs"
            />
            <p className="text-[10px] text-muted-foreground">
              Décris le découpage caméra entre l'image de départ et celle
              d'arrivée. Ce texte est compilé via Omni (les <code>@noms</code>{' '}
              deviennent <code>&lt;&lt;&lt;element_N&gt;&gt;&gt;</code>) avant
              d'être passé à Kling.
            </p>
          </div>
        </div>

        {/* Compiled brief preview — what Kling actually receives. Lets the
            user verify @mentions / shot tags resolved before burning a credit. */}
        {(compiledAction || compiledActionPlan) && (
          <div className="rounded-md border bg-muted/10">
            <button
              type="button"
              onClick={() => setBriefOpen((v) => !v)}
              className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs"
            >
              <span className="flex items-center gap-1.5 font-medium">
                <Sparkles className="size-3 text-primary" />
                Brief compilé pour Kling
                <span className="rounded bg-primary/15 px-1 text-[10px] text-primary">
                  aperçu
                </span>
              </span>
              {briefOpen ? (
                <ChevronUp className="size-3.5 text-muted-foreground" />
              ) : (
                <ChevronDown className="size-3.5 text-muted-foreground" />
              )}
            </button>
            {briefOpen && (
              <div className="space-y-2 border-t px-3 py-2 text-[11px]">
                {compiledActionPlan && (
                  <div>
                    <p className="mb-0.5 font-mono text-[10px] uppercase tracking-wide text-muted-foreground">
                      Camera plan
                    </p>
                    <pre className="whitespace-pre-wrap break-words font-mono text-[11px]">
                      {compiledActionPlan}
                    </pre>
                  </div>
                )}
                {compiledAction && (
                  <div>
                    <p className="mb-0.5 font-mono text-[10px] uppercase tracking-wide text-muted-foreground">
                      Action
                    </p>
                    <pre className="whitespace-pre-wrap break-words font-mono text-[11px]">
                      {compiledAction}
                    </pre>
                  </div>
                )}
                <p className="text-[10px] text-muted-foreground">
                  La timeline du dialogue (par tour de parole) est ajoutée
                  automatiquement côté serveur pour le lip-sync.
                </p>
              </div>
            )}
          </div>
        )}

        {/* Duration audit — actionable info about the dialogue / video fit. */}
        {estimate.words > 0 && (
          <div
            className={cn(
              'rounded-md border px-3 py-2 text-[11px]',
              dialogueOverflows
                ? 'border-yellow-500/40 bg-yellow-500/5 text-yellow-700 dark:text-yellow-400'
                : 'border-border bg-muted/10 text-muted-foreground',
            )}
          >
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span>
                Dialogue : <strong>{estimate.words}</strong> mots ·{' '}
                <strong>{estimate.syllables}</strong> syllabes
                {estimate.lineCount > 0 && (
                  <> · <strong>{estimate.lineCount}</strong> ligne{estimate.lineCount > 1 ? 's' : ''}</>
                )}
              </span>
              <span>
                ≈ <strong>{estimate.estimatedSeconds}s</strong>{' '}
                <span className="opacity-60">(estimation)</span>
              </span>
              {measuredSeconds !== null && (
                <span>
                  ≈ <strong>{measuredSeconds}s</strong>{' '}
                  <span className="opacity-60">(mesuré navigateur)</span>
                </span>
              )}
              <span>
                Vidéo : <strong>{duration}s</strong>
              </span>
              <button
                type="button"
                onClick={previewSpeech}
                className="ml-auto inline-flex items-center gap-1 rounded border bg-background/60 px-2 py-0.5 text-[10px] hover:bg-background"
                title="Lit le dialogue avec la voix du navigateur pour mesurer la vraie durée."
              >
                {isSpeaking ? (
                  <>
                    <Square className="size-3" /> Stop
                  </>
                ) : (
                  <>
                    <Mic className="size-3" /> Tester la lecture
                  </>
                )}
              </button>
            </div>
            {dialogueOverflows && (
              <p className="mt-1 flex items-start gap-1.5">
                <AlertCircle className="mt-0.5 size-3 shrink-0" />
                <span>
                  Le dialogue dépasse la durée vidéo —{' '}
                  {duration < KLING_DURATIONS[KLING_DURATIONS.length - 1] ? (
                    <>
                      monte à {estimate.recommendedSeconds}s ou raccourcis tes
                      répliques.
                    </>
                  ) : (
                    <>
                      le dialogue est trop long pour 15s (~70 syllabes max).
                      Découpe en deux scènes.
                    </>
                  )}
                </span>
              </p>
            )}
            {splitPreview && (
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded border border-yellow-500/40 bg-yellow-500/10 px-2 py-1.5">
                <span className="text-[11px]">
                  Coupure proposée :{' '}
                  <strong>{splitPreview.firstLines.length} ligne(s)</strong>{' '}
                  ici (~{splitPreview.firstSyllables} syll.) +{' '}
                  <strong>{splitPreview.rest.length} ligne(s)</strong> dans une
                  nouvelle scène (~{splitPreview.restSyllables} syll.)
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={splitScene}
                  disabled={isSplitting}
                  className="h-7"
                >
                  {isSplitting ? (
                    <Spinner className="mr-1 size-3" />
                  ) : (
                    <Scissors className="mr-1 size-3" />
                  )}
                  Découper la scène
                </Button>
              </div>
            )}
          </div>
        )}

        {video.status === 'error' && video.error && (
          <p className="flex items-start gap-1.5 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
            <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
            <span className="break-words">{video.error}</span>
          </p>
        )}

        {video.url && video.status === 'ready' ? (
          <>
            <video
              key={video.url}
              src={video.url}
              controls
              playsInline
              className="w-full rounded-md"
            />
            <SubtitleExporter
              dialogue={dialogue ?? ''}
              videoDurationSeconds={video.durationSeconds ?? duration}
            />
          </>
        ) : isPolling ? (
          <div className="flex items-center gap-2 rounded-md border bg-background/60 px-3 py-2 text-xs text-muted-foreground">
            <Spinner className="size-3.5" />
            Encodage en cours… on poll toutes les 6 s.
          </div>
        ) : null}

        <p className="text-[10px] text-muted-foreground">
          {video.provider ? `Fournisseur : ${video.provider}` : 'Provider par défaut'}
        </p>
      </CardContent>
    </Card>
  );
}

/**
 * Compact pill-group to pick the Kling video duration. Highlights the
 * value the dialogue estimator recommends so the user has a sane default
 * without having to learn the math.
 */
function DurationPicker({
  value,
  estimatedSeconds,
  onChange,
  disabled,
}: {
  value: KlingDuration;
  estimatedSeconds: number;
  onChange: (v: KlingDuration) => void;
  disabled: boolean;
}) {
  return (
    <div className="flex items-center gap-1 rounded-md border bg-muted/20 p-0.5">
      {KLING_DURATIONS.map((d) => {
        const fits = estimatedSeconds <= d;
        return (
          <button
            key={d}
            type="button"
            onClick={() => onChange(d)}
            disabled={disabled}
            title={
              fits
                ? `${d}s — couvre tes ${estimatedSeconds || 0}s de dialogue`
                : `${d}s — trop court pour ${estimatedSeconds}s de dialogue`
            }
            className={cn(
              'relative rounded px-2 py-0.5 text-xs tabular-nums transition',
              value === d
                ? 'bg-primary text-primary-foreground'
                : 'text-muted-foreground hover:bg-background',
              disabled && 'opacity-50',
            )}
          >
            {d}s
          </button>
        );
      })}
    </div>
  );
}

function FrameThumb({
  url,
  label,
}: {
  url: string | null;
  label: string;
}) {
  return (
    <div className="flex flex-col items-center gap-1">
      <div className="relative aspect-[9/16] w-16 overflow-hidden rounded-md border bg-muted/20">
        {url ? (
          <Image
            src={url}
            alt={label}
            fill
            sizes="64px"
            className="object-cover"
            unoptimized
          />
        ) : (
          <div className="flex h-full items-center justify-center text-[10px] text-muted-foreground">
            ?
          </div>
        )}
      </div>
      <span className="text-[10px] uppercase tracking-wide text-muted-foreground">
        {label}
      </span>
    </div>
  );
}

function StatusBadge({ status }: { status: SceneEditViewVideoState['status'] }) {
  if (status === 'idle') return null;
  const label =
    status === 'queued'
      ? 'En file'
      : status === 'processing'
        ? 'Encodage…'
        : status === 'ready'
          ? 'Prête'
          : 'Erreur';
  const tone =
    status === 'ready'
      ? 'bg-primary text-primary-foreground'
      : status === 'error'
        ? 'bg-destructive/20 text-destructive'
        : 'bg-muted text-muted-foreground';
  return (
    <span
      className={cn(
        'rounded px-1.5 py-0.5 text-[10px] font-medium',
        tone,
      )}
    >
      {label}
    </span>
  );
}

/**
 * Subtitle download row. Rebuilds the same DialogueTimeline that fed the
 * Kling prompt and renders it as SRT (universal) or VTT (web/HTML5).
 *
 * Generation is on-demand and entirely client-side: we serialize the
 * timeline to a Blob and trigger a download. No server round-trip — the
 * source of truth is already in the page state (dialogue + duration).
 */
function SubtitleExporter({
  dialogue,
  videoDurationSeconds,
}: {
  dialogue: string;
  videoDurationSeconds: number;
}) {
  const timeline = useMemo(
    () => buildDialogueTimeline(dialogue, videoDurationSeconds),
    [dialogue, videoDurationSeconds],
  );
  if (!timeline || timeline.turns.length === 0) return null;

  const download = (kind: 'srt' | 'vtt') => {
    const text = kind === 'srt' ? renderSrt(timeline) : renderVtt(timeline);
    const blob = new Blob([text], {
      type: kind === 'srt' ? 'application/x-subrip' : 'text/vtt',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const fname = `scene-subtitles.${kind}`;
    a.href = url;
    a.download = fname;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    toast.success(`${fname} téléchargé`);
  };

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-md border bg-muted/10 px-3 py-2 text-[11px]">
      <Captions className="size-3.5 text-primary" />
      <span className="text-muted-foreground">
        Sous-titres ({timeline.turns.length} cue{timeline.turns.length > 1 ? 's' : ''})
        {' '}— alignés sur la timeline du dialogue.
      </span>
      <div className="ml-auto flex gap-1.5">
        <button
          type="button"
          onClick={() => download('srt')}
          className="rounded border bg-background px-2 py-0.5 text-[11px] hover:bg-background/70"
          title="SubRip — universel (CapCut, Premiere, FFmpeg, TikTok…)"
        >
          .srt
        </button>
        <button
          type="button"
          onClick={() => download('vtt')}
          className="rounded border bg-background px-2 py-0.5 text-[11px] hover:bg-background/70"
          title="WebVTT — web/HTML5 native"
        >
          .vtt
        </button>
      </div>
    </div>
  );
}
