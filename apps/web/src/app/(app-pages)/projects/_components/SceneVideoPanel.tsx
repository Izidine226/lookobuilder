'use client';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Spinner } from '@/components/ui/spinner';
import {
  animateSceneAction,
  applySceneVideoGenerationAction,
  deleteSceneVideoGenerationAction,
  exportSceneGrokImageAdaptationInputDraftAction,
  exportSceneGrokPromptImageAdaptedPreviewAction,
  exportSceneGrokPromptPreviewAction,
  generateActionPlanAction,
  pollSceneVideoAction,
  setSceneVideoTrimAction,
  splitSceneAction,
  updateSceneAction,
  type SceneEditViewVideoState,
  type SceneVideoGenerationItem,
} from '@/data/user/scenes';
import { listVideoProvidersAction } from '@/data/user/animate-shot';

interface ProviderOption {
  id: string;
  label: string;
  supportsResolution: boolean;
  resolutions: readonly string[];
  /** [min, max] in seconds — drives which duration chips are clickable. */
  durationRange: readonly [number, number];
  /** Reference-image capability — used to render a hint under the picker
   *  so the user knows whether the chosen provider will see the cast
   *  photos as raw URLs or only via Kling-library element_ids. */
  maxReferenceImagesByUrl?: number;
  maxReferenceImagesById?: number;
}

/** Short suffix appended to each option label so the user sees, in the
 *  dropdown itself, how the provider consumes cast / décor photos. */
function describeReferenceCapability(p: ProviderOption): string {
  const url = p.maxReferenceImagesByUrl ?? 0;
  const id = p.maxReferenceImagesById ?? 0;
  if (url === 0 && id === 0) return 'sans réfs';
  if (url > 0 && id === 0) return `${url} réfs URL`;
  if (url === 0 && id > 0) return `${id} réfs (Kling library)`;
  return `${url} URL + ${id} library`;
}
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
  Copy,
  Download,
  Film,
  Mic,
  Play,
  RefreshCw,
  Scissors,
  Sparkles,
  Square,
  Trash2,
  Wand2,
} from 'lucide-react';
import { ActionCostHint } from '../../_components/ActionCostHint';
import { VideoTrimDialog } from './VideoTrimDialog';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { usePollWithBackoff } from '@/hooks/use-poll-with-backoff';
import { estimateDialogueDuration } from '../_domain/dialogue-duration';
import {
  findSplitPoint,
  SYLLABLE_BUDGET,
} from '../_domain/dialogue-split';
import { buildDialogueTimeline } from '../_domain/dialogue-timeline';
import { renderSrt, renderVtt } from '../_domain/timeline-to-subtitles';
import { ExportSceneAnimateDialog } from './ExportSceneAnimateDialog';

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
  /** Silent hold (s) reserved at the start of the scene before the first
   *  spoken line — prevents brutal scene-to-scene chaining. Controlled by
   *  the editor so the live timeline + subtitles reflect the value. */
  openingBeatSeconds: number;
  onOpeningBeatChange: (next: number) => void;
  /** Silent hold (s) reserved after the last spoken line. */
  closingBeatSeconds: number;
  onClosingBeatChange: (next: number) => void;
  /** Initial values from the loader, used as the dirty-check baseline so we
   *  only POST the patch when the user actually edits a beat. */
  initialOpeningBeatSeconds: number;
  initialClosingBeatSeconds: number;
  /** Finished clips for this scene (newest first) — history + catalog source. */
  initialVideoGenerations: SceneVideoGenerationItem[];
}

/**
 * Master list of duration chips we'll ever offer. The actual list rendered
 * depends on the active provider's `capabilities.durationRange` — Kling
 * caps at 10s, Grok Imagine accepts 1–15s, future providers may differ.
 *
 * Why a discrete ladder rather than a free numeric input: the dialogue
 * timeline / SRT generator + the Kling pricing tiers all assume integer
 * seconds, and a ladder keeps the UI clickable from a phone too.
 */
const ALL_DURATIONS = [3, 5, 7, 10, 12, 15] as const;
/** Conservative fallback used while the provider list is still loading. */
const FALLBACK_DURATIONS = [5, 10] as const;
/** Keep initial history mount light: render only the newest N cards first. */
const INITIAL_HISTORY_VISIBLE = 5;
type DurationSec = number;
const GEMINI_PAYLOAD_DEBUG_MARKER = '[GEMINI_PAYLOAD_DEBUG]';

function extractGeminiPayloadDebug(errorText: string): string {
  const markerIndex = errorText.indexOf(GEMINI_PAYLOAD_DEBUG_MARKER);
  if (markerIndex === -1) return '';
  return errorText.slice(markerIndex + GEMINI_PAYLOAD_DEBUG_MARKER.length).trim();
}

function stripGeminiPayloadDebug(errorText: string): string {
  const markerIndex = errorText.indexOf(GEMINI_PAYLOAD_DEBUG_MARKER);
  if (markerIndex === -1) return errorText;
  return errorText.slice(0, markerIndex).trim();
}

function toDebugPanelContent(errorText: string): string {
  const extracted = extractGeminiPayloadDebug(errorText);
  if (extracted) return extracted;
  return JSON.stringify(
    {
      stage: 'image-adapted-grok-prompt',
      error: stripGeminiPayloadDebug(errorText),
      note: 'Aucun payload Gemini detaille n a ete capture pour cette erreur.',
    },
    null,
    2,
  );
}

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
  openingBeatSeconds,
  onOpeningBeatChange,
  closingBeatSeconds,
  onClosingBeatChange,
  initialOpeningBeatSeconds,
  initialClosingBeatSeconds,
  initialVideoGenerations,
}: SceneVideoPanelProps) {
  const [briefOpen, setBriefOpen] = useState(false);
  const [isGeneratingPlan, setIsGeneratingPlan] = useState(false);

  const generatePlan = async (opts: { userPrompt?: string } = {}) => {
    const manualPrompt = opts.userPrompt?.trim() ?? '';
    const useManualPrompt = manualPrompt.length > 0;
    if (!useManualPrompt && !action.trim() && !dialogue.trim()) {
      toast.error('Écris une instruction dans le plan, ou au moins l\'action / le dialogue.');
      return;
    }
    setIsGeneratingPlan(true);
    try {
      // Legacy `cast` field — kept for backwards-compat. Kept narrow to
      // characters, the catalog field below carries everything else.
      const cast = mentionOptions
        .filter((m) => m.kind === 'character')
        .map((m) => m.name);
      // Catalog for allowlist + resolution. We intentionally omit imageUrl
      // to keep the request body small (photos are fetched server-side if
      // needed). Sending data-URI imageUrls from the client would blow past
      // the Next.js 10MB body size limit.
      const catalog = mentionOptions.map((m) => ({
        name: m.name,
        kind: m.kind,
      }));
      const res = await generateActionPlanAction({
        action: useManualPrompt ? '' : action,
        dialogue: useManualPrompt ? '' : dialogue,
        cast,
        catalog,
        currentPlan: useManualPrompt ? '' : actionPlan,
        styleId,
        userPrompt: manualPrompt || undefined,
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
        useManualPrompt
          ? 'Plan régénéré depuis ton instruction'
          : actionPlan.trim()
            ? 'Plan régénéré'
            : 'Plan d\'action généré',
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Échec');
    } finally {
      setIsGeneratingPlan(false);
    }
  };
  const [video, setVideo] = useState(initialVideo);
  const [videoLanguage, setVideoLanguage] = useState(initialVideo.language);
  const [generations, setGenerations] = useState(initialVideoGenerations);
  const [historyVisibleCount, setHistoryVisibleCount] = useState(
    INITIAL_HISTORY_VISIBLE,
  );
  const [historyLoadErrors, setHistoryLoadErrors] = useState<Set<string>>(
    () => new Set(),
  );
  const [genBusyId, setGenBusyId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [isExportingGrok, setIsExportingGrok] = useState(false);
  const [grokPreview, setGrokPreview] = useState('');
  const [grokPreviewFilename, setGrokPreviewFilename] = useState(
    'grok-prompt.txt',
  );
  const [grokPreviewError, setGrokPreviewError] = useState<string | null>(null);
  const [grokPreviewLoading, setGrokPreviewLoading] = useState(false);
  const [isCopyingPrompt, setIsCopyingPrompt] = useState(false);
  const [grokImageAdaptedPreview, setGrokImageAdaptedPreview] = useState("");
  const [grokImageAdaptedFilename, setGrokImageAdaptedFilename] = useState(
    "grok-prompt-adapted.txt"
  );
  const [grokImageAdaptedError, setGrokImageAdaptedError] = useState<
    string | null
  >(null);
  const [grokImageAdaptedLoading, setGrokImageAdaptedLoading] = useState(false);
  const [grokAdaptationInputLoading, setGrokAdaptationInputLoading] =
    useState(false);
  const [grokAdaptationInputPrompt, setGrokAdaptationInputPrompt] = useState("");
  const [geminiPayloadDebug, setGeminiPayloadDebug] = useState('');
  const [isExportingImageAdaptedGrok, setIsExportingImageAdaptedGrok] =
    useState(false);
  const [isCopyingImageAdaptedPrompt, setIsCopyingImageAdaptedPrompt] =
    useState(false);

  useEffect(() => {
    setGenerations(initialVideoGenerations);
    setHistoryVisibleCount(INITIAL_HISTORY_VISIBLE);
    setHistoryLoadErrors(new Set());
  }, [initialVideoGenerations]);

  // Persisted trim window. Local copy is updated on save (via the dialog)
  // so the inline player can clamp playback without a full reload.
  const [trimStart, setTrimStart] = useState<number | null>(
    initialVideo.trimStart ?? null,
  );
  const [trimEnd, setTrimEnd] = useState<number | null>(
    initialVideo.trimEnd ?? null,
  );
  const [trimDialogOpen, setTrimDialogOpen] = useState(false);
  // Reset whenever a fresh video lands so we don't carry stale values.
  useEffect(() => {
    setTrimStart(initialVideo.trimStart ?? null);
    setTrimEnd(initialVideo.trimEnd ?? null);
  }, [initialVideo.url, initialVideo.trimStart, initialVideo.trimEnd]);

  const persistTrim = async (
    startSeconds: number | null,
    endSeconds: number | null,
  ) => {
    const res = await setSceneVideoTrimAction({
      sceneId,
      startSeconds,
      endSeconds,
    });
    if (res?.serverError) {
      throw new Error(res.serverError);
    }
    setTrimStart(startSeconds);
    setTrimEnd(endSeconds);
    toast.success('Découpage enregistré');
  };

  const hasTrim = trimStart !== null || trimEnd !== null;

  // Provider picker — populated from the server (configured providers only).
  const [providers, setProviders] = useState<ProviderOption[]>([]);
  const [providerId, setProviderId] = useState<string | undefined>(
    initialVideo.provider ?? undefined,
  );
  const [resolution, setResolution] = useState<string | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await listVideoProvidersAction({});
        if (cancelled) return;
        const list = (res?.data ?? []).map((p) => ({
          id: p.id,
          label: p.label,
          supportsResolution: p.capabilities.supportedResolutions.length > 0,
          resolutions: p.capabilities.supportedResolutions,
          durationRange: p.capabilities.durationRange,
          maxReferenceImagesByUrl: p.capabilities.maxReferenceImagesByUrl,
          maxReferenceImagesById: p.capabilities.maxReferenceImagesById,
        }));
        setProviders(list);
        if (!providerId && list[0]) setProviderId(list[0].id);
      } catch {
        // listing is best-effort
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const currentProvider = providers.find((p) => p.id === providerId);
  // Start frame is mandatory; end frame is optional (Kling animates from
  // the start alone when no tail image is provided).
  const hasStartFrame = Boolean(startImageUrl);

  // Available durations for the active provider — filter the master ladder
  // to whatever fits its [min, max] range. Until the provider list lands
  // we fall back to a conservative pair (5/10) so the picker never renders
  // empty.
  const availableDurations = useMemo<readonly number[]>(() => {
    const range = currentProvider?.durationRange;
    if (!range) return FALLBACK_DURATIONS;
    const [min, max] = range;
    return ALL_DURATIONS.filter((d) => d >= min && d <= max);
  }, [currentProvider]);

  // Estimate how long the dialogue takes to speak so the user picks a
  // matching duration. Recomputed on every keystroke upstream.
  const estimate = useMemo(
    () => estimateDialogueDuration(dialogue ?? ''),
    [dialogue],
  );
  const [duration, setDuration] = useState<DurationSec>(() => {
    const reco = estimate.recommendedSeconds;
    // Pick the smallest available value ≥ recommended — closest fit that
    // still covers the dialogue. Falls back to the largest if nothing fits.
    const fit =
      availableDurations.find((d) => d >= reco) ??
      availableDurations[availableDurations.length - 1] ??
      5;
    return fit;
  });

  // If the dialogue grows past the picked duration, bump the picker to the
  // recommended one — but only if the user hadn't manually overridden.
  // Heuristic: keep manual override sticky once the user clicks a different
  // duration. We track that via a ref-like state.
  const [manualOverride, setManualOverride] = useState(false);
  useEffect(() => {
    if (manualOverride) return;
    const reco = estimate.recommendedSeconds;
    // Snap to the smallest available duration that covers the recommendation.
    const fit =
      availableDurations.find((d) => d >= reco) ??
      availableDurations[availableDurations.length - 1];
    if (fit && fit !== duration) {
      setDuration(fit);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [estimate.recommendedSeconds, manualOverride, availableDurations]);

  // When the user switches provider, snap the current value to the closest
  // duration the new provider supports — avoids submitting "15s" to a
  // provider that maxes at 10s.
  useEffect(() => {
    if (availableDurations.length === 0) return;
    if (availableDurations.includes(duration)) return;
    const next =
      availableDurations.find((d) => d >= duration) ??
      availableDurations[availableDurations.length - 1];
    setDuration(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [availableDurations]);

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
  const displayedGenerations = generations.slice(0, historyVisibleCount);
  const remainingHistoryCount = Math.max(
    0,
    generations.length - historyVisibleCount,
  );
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

  // Backoff polling: 3s → 30s. Cuts request volume ~80% on long-running jobs.
  usePollWithBackoff({
    enabled: isPolling,
    onTick: async () => {
      const res = await pollSceneVideoAction({ sceneId });
      if (res?.data) {
        let becameReady = false;
        setVideo((prev) => {
          becameReady =
            res.data!.status === 'ready' &&
            Boolean(res.data!.videoUrl) &&
            (prev.status === 'queued' || prev.status === 'processing');
          return {
            ...prev,
            status: res.data!.status,
            url: res.data!.videoUrl ?? prev.url,
            jobId: res.data!.jobId ?? prev.jobId,
            error: res.data!.error ?? prev.error,
          };
        });
        if (becameReady) router.refresh();
      }
    },
    onError: (err) => {
      setVideo((prev) => ({
        ...prev,
        status: 'error',
        error: err instanceof Error ? err.message : 'Polling échoué',
      }));
    },
  });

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
        // biome-ignore lint/suspicious/noExplicitAny: provider id narrowed server-side
        provider: providerId as any,
        // biome-ignore lint/suspicious/noExplicitAny: resolution narrowed server-side
        resolution: resolution as any,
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
        const data = res.data;
        setVideo((prev) => ({
          ...prev,
          status: data.status,
          provider: data.provider ?? prev.provider,
          jobId: data.jobId ?? null,
          url: data.videoUrl ?? null,
          error: data.error ?? null,
        }));
        if (data.status === 'error') {
          toast.error(data.error ?? 'Erreur lors de la génération.');
        } else if (data.status === 'ready') {
          toast.success('Vidéo prête');
          router.refresh();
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

  const exportGrokPrompts = async () => {
    if (isExportingGrok) return;
    if (!grokPreview.trim()) {
      toast.error(grokPreviewError ?? 'Prompt Grok vide.');
      return;
    }
    setIsExportingGrok(true);
    try {
      const blob = new Blob([grokPreview], {
        type: 'text/plain;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = grokPreviewFilename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success('Prompt Grok exporté (.txt)');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Échec export Grok');
    } finally {
      setIsExportingGrok(false);
    }
  };

  const copyGrokPrompt = async () => {
    if (isCopyingPrompt) return;
    if (!grokPreview.trim()) {
      toast.error(grokPreviewError ?? 'Prompt Grok vide.');
      return;
    }
    setIsCopyingPrompt(true);
    try {
      await navigator.clipboard.writeText(grokPreview);
      toast.success('Prompt Grok copié');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Copie échouée');
    } finally {
      setIsCopyingPrompt(false);
    }
  };

  const generateImageAdaptedGrokPrompt = async () => {
    if (grokImageAdaptedLoading) return;
    if (!startImageUrl) {
      setGrokImageAdaptedPreview("");
      setGrokImageAdaptedFilename("grok-prompt-adapted.txt");
      setGeminiPayloadDebug('');
      setGrokImageAdaptedError(
        "Sélectionne une image de départ pour adapter le prompt Grok."
      );
      return;
    }
    setGrokImageAdaptedLoading(true);
    setGrokImageAdaptedError(null);
    try {
      const res = await exportSceneGrokPromptImageAdaptedPreviewAction({
        sceneId,
        projectId,
        action,
        actionPlan,
        dialogue,
        startImageUrl,
        aspectRatio: "9:16",
      });
      if (res?.serverError) {
        setGrokImageAdaptedPreview("");
        setGrokImageAdaptedFilename("grok-prompt-adapted.txt");
        setGeminiPayloadDebug(toDebugPanelContent(res.serverError));
        setGrokImageAdaptedError(stripGeminiPayloadDebug(res.serverError));
        return;
      }
      const data = res?.data;
      if (!data) {
        setGrokImageAdaptedPreview("");
        setGrokImageAdaptedFilename("grok-prompt-adapted.txt");
        setGeminiPayloadDebug('');
        setGrokImageAdaptedError(
          "Réponse vide pendant l'adaptation du prompt Grok."
        );
        return;
      }
      setGrokImageAdaptedPreview(data.content);
      setGrokImageAdaptedFilename(data.filename);
      if (data.geminiPayloadDebug) {
        setGeminiPayloadDebug(JSON.stringify(data.geminiPayloadDebug, null, 2));
      } else {
        setGeminiPayloadDebug(
          JSON.stringify(
            {
              stage: 'image-adapted-grok-prompt',
              warning: 'La reponse ne contient pas geminiPayloadDebug.',
            },
            null,
            2,
          ),
        );
      }
      toast.success("Prompt Grok adapté avec les images");
    } catch (err) {
      setGrokImageAdaptedPreview("");
      setGrokImageAdaptedFilename("grok-prompt-adapted.txt");
      const msg = err instanceof Error ? err.message : "Adaptation Grok échouée";
      setGeminiPayloadDebug(toDebugPanelContent(msg));
      setGrokImageAdaptedError(
        stripGeminiPayloadDebug(msg)
      );
    } finally {
      setGrokImageAdaptedLoading(false);
    }
  };

  const previewImageAdaptationInputWithoutApi = async () => {
    if (grokAdaptationInputLoading) return;
    if (!startImageUrl) {
      toast.error("Sélectionne une image de départ d'abord.");
      return;
    }
    setGrokAdaptationInputLoading(true);
    try {
      const res = await exportSceneGrokImageAdaptationInputDraftAction({
        sceneId,
        projectId,
        action,
        actionPlan,
        dialogue,
        startImageUrl,
        aspectRatio: "9:16",
      });
      if (res?.serverError) {
        toast.error(res.serverError);
        return;
      }
      const data = res?.data;
      if (!data) {
        toast.error("Réponse vide pour le draft sans API.");
        return;
      }
      setGrokAdaptationInputPrompt(data.content);
      setGeminiPayloadDebug(JSON.stringify(data.geminiDraftPayload, null, 2));
      toast.success("Prompt d'entrée IA prêt (sans envoi API)");
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Prévisualisation sans API échouée"
      );
    } finally {
      setGrokAdaptationInputLoading(false);
    }
  };

  const copyImageAdaptedGrokPrompt = async () => {
    if (isCopyingImageAdaptedPrompt) return;
    if (!grokImageAdaptedPreview.trim()) {
      toast.error(grokImageAdaptedError ?? "Prompt Grok adapté vide.");
      return;
    }
    setIsCopyingImageAdaptedPrompt(true);
    try {
      await navigator.clipboard.writeText(grokImageAdaptedPreview);
      toast.success("Prompt Grok adapté copié");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Copie échouée");
    } finally {
      setIsCopyingImageAdaptedPrompt(false);
    }
  };

  const exportImageAdaptedGrokPrompt = async () => {
    if (isExportingImageAdaptedGrok) return;
    if (!grokImageAdaptedPreview.trim()) {
      toast.error(grokImageAdaptedError ?? "Prompt Grok adapté vide.");
      return;
    }
    setIsExportingImageAdaptedGrok(true);
    try {
      const blob = new Blob([grokImageAdaptedPreview], {
        type: "text/plain;charset=utf-8",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = grokImageAdaptedFilename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success("Prompt Grok adapté exporté (.txt)");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Échec export Grok");
    } finally {
      setIsExportingImageAdaptedGrok(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      if (!startImageUrl) {
        setGrokPreview('');
        setGrokPreviewFilename('grok-prompt.txt');
        setGrokPreviewError(
          "Sélectionne une image de départ pour construire le prompt Grok.",
        );
        return;
      }
      setGrokPreviewLoading(true);
      setGrokPreviewError(null);
      try {
        const res = await exportSceneGrokPromptPreviewAction({
          sceneId,
          projectId,
          action,
          actionPlan,
          dialogue,
          startImageUrl,
          aspectRatio: '9:16',
        });
        if (cancelled) return;
        if (res?.serverError) {
          setGrokPreview('');
          setGrokPreviewFilename('grok-prompt.txt');
          setGrokPreviewError(res.serverError);
          return;
        }
        const data = res?.data;
        if (!data) {
          setGrokPreview('');
          setGrokPreviewFilename('grok-prompt.txt');
          setGrokPreviewError('Réponse vide pendant la prévisualisation Grok.');
          return;
        }
        setGrokPreview(data.content);
        setGrokPreviewFilename(data.filename);
      } catch (err) {
        if (cancelled) return;
        setGrokPreview('');
        setGrokPreviewFilename('grok-prompt.txt');
        setGrokPreviewError(
          err instanceof Error ? err.message : 'Prévisualisation Grok échouée',
        );
      } finally {
        if (!cancelled) setGrokPreviewLoading(false);
      }
    }, 500);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [sceneId, projectId, action, actionPlan, dialogue, startImageUrl]);

  useEffect(() => {
    setGrokImageAdaptedPreview("");
    setGrokImageAdaptedFilename("grok-prompt-adapted.txt");
    setGrokImageAdaptedError(null);
  }, [sceneId, projectId, action, actionPlan, dialogue, startImageUrl]);

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2 text-sm">
              <Film className="size-4 text-primary" /> Vidéo de la scène
            </CardTitle>
            <p className="text-[11px] text-muted-foreground">
              Phase 2 : le fournisseur sélectionné interpole entre l'image de
              départ et l'image d'arrivée (si présente) en suivant ton plan
              d'action. Le décor et les personnages restent fidèles.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {providers.length > 0 && (
              <select
                aria-label="Fournisseur vidéo"
                className="h-8 rounded-md border bg-background px-2 text-xs"
                value={providerId ?? ''}
                onChange={(e) => {
                  setProviderId(e.target.value);
                  setResolution(undefined);
                }}
                disabled={submitting || isPolling}
              >
                {providers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label} — {describeReferenceCapability(p)}
                  </option>
                ))}
              </select>
            )}
            {currentProvider?.supportsResolution && (
              <select
                aria-label="Résolution"
                className="h-8 rounded-md border bg-background px-2 text-xs"
                value={resolution ?? ''}
                onChange={(e) => setResolution(e.target.value || undefined)}
                disabled={submitting || isPolling}
              >
                <option value="">Auto</option>
                {currentProvider.resolutions.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            )}
            <select
              aria-label="Langue du dialogue"
              className="h-8 rounded-md border bg-background px-2 text-xs"
              value={videoLanguage}
              onChange={async (e) => {
                const next = e.target.value;
                setVideoLanguage(next);
                try {
                  await updateSceneAction({
                    id: sceneId,
                    projectId,
                    videoLanguage: next,
                  });
                  toast.success(`Langue passée en ${next === 'fr' ? 'Français' : 'Anglais'}`);
                } catch {
                  toast.error('Échec de la mise à jour de la langue');
                }
              }}
              disabled={submitting || isPolling}
            >
              <option value="en">🇺🇸 EN</option>
              <option value="fr">🇫🇷 FR</option>
            </select>
            <DurationPicker
              value={duration}
              durations={availableDurations}
              estimatedSeconds={estimate.estimatedSeconds}
              onChange={(d) => {
                setDuration(d);
                setManualOverride(true);
              }}
              disabled={submitting || isPolling}
            />
            <StatusBadge status={video.status} />
            <ExportSceneAnimateDialog
              sceneId={sceneId}
              durationSeconds={Number(duration)}
              aspectRatio="9:16"
              resolution={resolution as '480p' | '720p' | '1080p' | undefined}
              providerHint={providerId}
              startImageUrl={startImageUrl}
              endImageUrl={endImageUrl}
            />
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
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  generatePlan({ userPrompt: actionPlan.trim() || undefined })
                }
                disabled={isGeneratingPlan}
                className="h-7"
                title={
                  actionPlan.trim()
                    ? 'Régénère le plan depuis le texte saisi dans cette zone (prioritaire)'
                    : 'Génère un plan caméra à partir de l\'action et du dialogue'
                }
              >
                {isGeneratingPlan ? (
                  <Spinner className="mr-1 size-3" />
                ) : (
                  <Wand2 className="mr-1 size-3" />
                )}
                {actionPlan.trim() ? 'Régénérer' : 'Générer le plan'}
                <ActionCostHint feature="generate_action_plan" />
              </Button>
            </div>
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
              rows={8}
              placeholder={`Plan vidéo structuré en 5 sections (clique sur la baguette pour le générer automatiquement) :

CAMÉRA : position + cadrage (gros plan / plan moyen / plan large) + mouvement (push-in / pan / dolly) + vitesse.
SUJETS : qui est dans le cadre (@Nom), position (gauche / centre / droite), pose, regard, sujet principal à suivre.
ACTION : découpage temporel court (0-2s, 2-5s, …) — ce qui se passe à l'image, bloc par bloc.
DIALOGUE : qui parle à quel bloc, qui écoute, qui réagit. Ne recopie pas les répliques — elles sont injectées séparément.
LUMIÈRE : style, intensité, couleur dominante, ambiance.

Astuce : si l'image source contient déjà tout, écris juste ton intention (« gros plan rétroviseur sur @Idriss ») et clique sur Générer le plan — l'IA remplit les 5 sections.`}
              className="text-xs font-mono"
            />
            <p className="text-[10px] text-muted-foreground">
              Plan structuré en 5 sections (caméra / sujets / action / dialogue
              / lumière). Évite les contradictions caméra (« gros plan miroir »
              + « on voit la route » + « il regarde l'arrière » → impossible
              géométriquement). Les <code>@noms</code> deviennent{' '}
              <code>&lt;&lt;&lt;element_N&gt;&gt;&gt;</code> via Omni avant
              d'atteindre Kling / Grok. Le dialogue est ajouté en bas du brief
              avec sa timeline — pas besoin de le recopier ici.
            </p>

            <div className="mt-2 grid grid-cols-2 gap-3 rounded-md border bg-muted/10 p-2">
              <div className="space-y-1">
                <Label htmlFor="scene-opening-beat" className="text-[11px]">
                  Beat d'ouverture (s)
                </Label>
                <input
                  id="scene-opening-beat"
                  type="number"
                  min={0}
                  max={3}
                  step={0.1}
                  value={openingBeatSeconds}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    onOpeningBeatChange(Number.isFinite(v) ? v : 0);
                  }}
                  onBlur={() => {
                    if (openingBeatSeconds === initialOpeningBeatSeconds) return;
                    void updateSceneAction({
                      id: sceneId,
                      projectId,
                      openingBeatSeconds,
                    });
                  }}
                  className="h-8 w-full rounded-md border bg-background px-2 text-xs"
                />
                <p className="text-[10px] text-muted-foreground">
                  Silence avant la 1re réplique. Évite l'enchaînement brutal
                  avec la scène précédente.
                </p>
              </div>
              <div className="space-y-1">
                <Label htmlFor="scene-closing-beat" className="text-[11px]">
                  Beat de fin (s)
                </Label>
                <input
                  id="scene-closing-beat"
                  type="number"
                  min={0}
                  max={3}
                  step={0.1}
                  value={closingBeatSeconds}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    onClosingBeatChange(Number.isFinite(v) ? v : 0);
                  }}
                  onBlur={() => {
                    if (closingBeatSeconds === initialClosingBeatSeconds) return;
                    void updateSceneAction({
                      id: sceneId,
                      projectId,
                      closingBeatSeconds,
                    });
                  }}
                  className="h-8 w-full rounded-md border bg-background px-2 text-xs"
                />
                <p className="text-[10px] text-muted-foreground">
                  Silence après la dernière réplique. Laisse respirer avant
                  la coupe.
                </p>
              </div>
            </div>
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
                Brief compilé pour {currentProvider?.label ?? 'le fournisseur'}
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

        <div className="space-y-2 rounded-md border bg-muted/10 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-medium">Prompt final Grok</p>
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={copyGrokPrompt}
                disabled={isCopyingPrompt || grokPreviewLoading || !grokPreview}
                className="h-7 px-2 text-[11px]"
              >
                {isCopyingPrompt ? (
                  <Spinner className="mr-1 size-3" />
                ) : (
                  <Copy className="mr-1 size-3" />
                )}
                Copier
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={exportGrokPrompts}
                disabled={isExportingGrok || grokPreviewLoading || !grokPreview}
                className="h-7 px-2 text-[11px]"
                title="Exporter uniquement le prompt final envoyé à Grok (.txt)"
              >
                {isExportingGrok ? (
                  <Spinner className="mr-1 size-3" />
                ) : (
                  <Download className="mr-1 size-3" />
                )}
                Exporter .txt
              </Button>
            </div>
          </div>
          <Textarea
            value={grokPreview}
            readOnly
            rows={10}
            placeholder={
              grokPreviewLoading
                ? 'Construction du prompt Grok…'
                : 'Le prompt Grok apparaîtra ici.'
            }
            className="font-mono text-xs"
          />
          {grokPreviewError ? (
            <p className="text-[11px] text-destructive">{grokPreviewError}</p>
          ) : (
            <p className="text-[11px] text-muted-foreground">
              Preview auto basée sur action + plan caméra + dialogue.
            </p>
          )}
        </div>

        <div className="space-y-2 rounded-md border bg-muted/10 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-medium">
              Prompt de départ IA (sans envoi API)
            </p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={previewImageAdaptationInputWithoutApi}
              disabled={grokAdaptationInputLoading || !startImageUrl}
              className="h-7 px-2 text-[11px]"
              title="Préparer le prompt d'entrée de l'adaptation IA sans appel Gemini"
            >
              {grokAdaptationInputLoading ? (
                <Spinner className="mr-1 size-3" />
              ) : (
                <Wand2 className="mr-1 size-3" />
              )}
              Voir sans API
            </Button>
          </div>
          <Textarea
            value={grokAdaptationInputPrompt}
            readOnly
            rows={8}
            placeholder="Le prompt d'entrée IA apparaîtra ici sans envoi API."
            className="font-mono text-xs"
          />
          <p className="text-[11px] text-muted-foreground">
            C'est le texte de départ qui sert à construire le prompt final Grok
            adapté avec images.
          </p>
        </div>

        <div className="space-y-2 rounded-md border bg-muted/10 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-medium">Prompt Grok adapté avec images</p>
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={generateImageAdaptedGrokPrompt}
                disabled={grokImageAdaptedLoading || !startImageUrl}
                className="h-7 px-2 text-[11px]"
                title="Adapter le prompt via l'image principale + visages des personnages"
              >
                {grokImageAdaptedLoading ? (
                  <Spinner className="mr-1 size-3" />
                ) : (
                  <Sparkles className="mr-1 size-3" />
                )}
                Adapter avec images
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={copyImageAdaptedGrokPrompt}
                disabled={
                  isCopyingImageAdaptedPrompt ||
                  grokImageAdaptedLoading ||
                  !grokImageAdaptedPreview
                }
                className="h-7 px-2 text-[11px]"
              >
                {isCopyingImageAdaptedPrompt ? (
                  <Spinner className="mr-1 size-3" />
                ) : (
                  <Copy className="mr-1 size-3" />
                )}
                Copier
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={exportImageAdaptedGrokPrompt}
                disabled={
                  isExportingImageAdaptedGrok ||
                  grokImageAdaptedLoading ||
                  !grokImageAdaptedPreview
                }
                className="h-7 px-2 text-[11px]"
                title="Exporter le prompt adapté (.txt)"
              >
                {isExportingImageAdaptedGrok ? (
                  <Spinner className="mr-1 size-3" />
                ) : (
                  <Download className="mr-1 size-3" />
                )}
                Exporter .txt
              </Button>
            </div>
          </div>
          <Textarea
            value={grokImageAdaptedPreview}
            readOnly
            rows={10}
            placeholder={
              grokImageAdaptedLoading
                ? "Adaptation du prompt Grok en cours…"
                : "Clique sur « Adapter avec images » pour générer une version adaptée."
            }
            className="font-mono text-xs"
          />
          {grokImageAdaptedError ? (
            <p className="text-[11px] text-destructive">{grokImageAdaptedError}</p>
          ) : (
            <p className="text-[11px] text-muted-foreground">
              Nouvelle version basée sur l&apos;image de scène + photos personnages
              (comparaison sans toucher au prompt actuel).
            </p>
          )}
        </div>
        <div className="space-y-2 rounded-md border bg-muted/10 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-medium">Payload Gemini envoye (debug)</p>
          </div>
          <Textarea
            value={geminiPayloadDebug}
            readOnly
            rows={10}
            placeholder={
              grokImageAdaptedLoading
                ? "Construction du payload Gemini…"
                : "Le payload Gemini apparaitra ici apres « Adapter avec images »."
            }
            className="font-mono text-xs"
          />
          <p className="text-[11px] text-muted-foreground">
            Contient model, systemInstruction, config et chaque part envoyee
            (texte complet + metadonnees image, sans dump base64).
          </p>
        </div>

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
                  {(() => {
                    // Already at the highest available duration → tell the
                    // user to cut the scene rather than chase a longer clip
                    // the provider can't give them.
                    const max =
                      availableDurations[availableDurations.length - 1] ?? 15;
                    return duration < max ? (
                      <>
                        monte à {estimate.recommendedSeconds}s ou raccourcis
                        tes répliques.
                      </>
                    ) : (
                      <>
                        le dialogue est trop long pour {max}s (~70 syllabes
                        max). Découpe en deux scènes.
                      </>
                    );
                  })()}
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
              onLoadedMetadata={(e) => {
                const el = e.currentTarget;
                if (
                  trimStart !== null &&
                  trimStart > 0 &&
                  trimStart < el.duration
                ) {
                  el.currentTime = trimStart;
                }
              }}
              onTimeUpdate={(e) => {
                // Honour the persisted trim during playback so the user sees
                // exactly what will be exported.
                const el = e.currentTarget;
                const limit = trimEnd ?? Number.POSITIVE_INFINITY;
                if (el.currentTime >= limit) {
                  el.pause();
                  el.currentTime = limit;
                }
                if (trimStart !== null && el.currentTime < trimStart - 0.05) {
                  el.currentTime = trimStart;
                }
              }}
              className="mx-auto block aspect-[9/16] w-full max-w-[320px] rounded-md bg-black"
            />

            <div className="mx-auto flex w-full max-w-[320px] items-center justify-between gap-2 rounded-md border bg-muted/10 px-3 py-1.5 text-[11px]">
              <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                <Scissors className="size-3 text-primary" />
                {hasTrim ? (
                  <span>
                    Découpé :{' '}
                    <strong className="font-mono tabular-nums text-foreground">
                      {(trimStart ?? 0).toFixed(2)}s → {(trimEnd ?? video.durationSeconds ?? duration).toFixed(2)}s
                    </strong>
                  </span>
                ) : (
                  <span>Pas de découpage</span>
                )}
              </span>
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setTrimDialogOpen(true)}
                  className="h-7 px-2 text-[11px]"
                >
                  <Scissors className="mr-1 size-3" />
                  {hasTrim ? 'Modifier le découpage' : 'Découper'}
                </Button>
                <DownloadVideoButton
                  url={video.url}
                  filename={`scene-${sceneId}.mp4`}
                />
              </div>
            </div>

            <SubtitleExporter
              dialogue={dialogue ?? ''}
              videoDurationSeconds={
                (trimEnd ?? video.durationSeconds ?? duration) -
                (trimStart ?? 0)
              }
              openingBeatSeconds={openingBeatSeconds}
              closingBeatSeconds={closingBeatSeconds}
            />

            <VideoTrimDialog
              videoUrl={video.url}
              currentTrimStart={trimStart}
              currentTrimEnd={trimEnd}
              open={trimDialogOpen}
              onOpenChange={setTrimDialogOpen}
              onSave={persistTrim}
            />
          </>
        ) : isPolling ? (
          <div className="flex items-center gap-2 rounded-md border bg-background/60 px-3 py-2 text-xs text-muted-foreground">
            <Spinner className="size-3.5" />
            Encodage en cours… on poll toutes les 6 s.
          </div>
        ) : null}

        {generations.length > 0 && (
          <div className="space-y-2 rounded-md border bg-muted/10 p-3">
            <p className="text-xs font-medium">Historique des rendus</p>
            <p className="text-[10px] text-muted-foreground">
              Réactive un clip pour le remettre sur la scène. Les entrées sont
              aussi listées dans le catalogue du projet.
            </p>
            <div className="flex max-h-[320px] flex-col gap-3 overflow-y-auto pr-1">
              {displayedGenerations.map((g) => {
                const isActive =
                  video.status === 'ready' && video.url === g.videoUrl;
                const hasMediaError = historyLoadErrors.has(g.id);
                return (
                  <div
                    key={g.id}
                    className={cn(
                      'flex flex-col gap-2 rounded-md border bg-background/80 p-2 sm:flex-row sm:items-stretch',
                      isActive && 'ring-2 ring-primary/50',
                    )}
                  >
                    <video
                      src={g.videoUrl}
                      controls
                      playsInline
                      preload="none"
                      onError={() => {
                        setHistoryLoadErrors((prev) => {
                          const next = new Set(prev);
                          next.add(g.id);
                          return next;
                        });
                      }}
                      className="mx-auto aspect-[9/16] w-full max-w-[140px] shrink-0 rounded bg-black object-contain"
                    />
                    <div className="flex min-w-0 flex-1 flex-col justify-between gap-2 text-[11px]">
                      <div className="text-muted-foreground">
                        {new Date(g.createdAt).toLocaleString('fr-FR')}
                        {g.provider ? ` · ${g.provider}` : ''}
                        {g.durationSeconds != null ? ` · ${g.durationSeconds}s` : ''}
                        {isActive ? (
                          <span className="ml-2 font-medium text-primary">
                            (actif)
                          </span>
                        ) : null}
                        {hasMediaError ? (
                          <span className="ml-2 font-medium text-destructive">
                            (URL inaccessible)
                          </span>
                        ) : null}
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          className="h-7 text-[11px]"
                          disabled={genBusyId !== null || isActive}
                          onClick={async () => {
                            setGenBusyId(g.id);
                            try {
                              const res = await applySceneVideoGenerationAction({
                                generationId: g.id,
                                sceneId,
                                projectId,
                              });
                              if (res?.serverError) {
                                toast.error(res.serverError);
                                return;
                              }
                              setVideo((prev) => ({
                                ...prev,
                                status: 'ready',
                                url: g.videoUrl,
                                provider: g.provider,
                                jobId: g.jobId,
                                error: null,
                                durationSeconds: g.durationSeconds,
                              }));
                              toast.success('Clip activé sur la scène');
                              router.refresh();
                            } catch (err) {
                              toast.error(
                                err instanceof Error ? err.message : 'Échec',
                              );
                            } finally {
                              setGenBusyId(null);
                            }
                          }}
                        >
                          {genBusyId === g.id ? (
                            <Spinner className="mr-1 size-3" />
                          ) : null}
                          Activer
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-7 px-2 text-destructive hover:text-destructive"
                          disabled={genBusyId !== null}
                          title="Supprimer de l&apos;historique"
                          onClick={async () => {
                            setGenBusyId(g.id);
                            try {
                              const res = await deleteSceneVideoGenerationAction(
                                {
                                  generationId: g.id,
                                  projectId,
                                },
                              );
                              if (res?.serverError) {
                                toast.error(res.serverError);
                                return;
                              }
                              setGenerations((prev) =>
                                prev.filter((x) => x.id !== g.id),
                              );
                              setHistoryLoadErrors((prev) => {
                                if (!prev.has(g.id)) return prev;
                                const next = new Set(prev);
                                next.delete(g.id);
                                return next;
                              });
                              toast.success('Rendu retiré');
                              router.refresh();
                            } catch (err) {
                              toast.error(
                                err instanceof Error ? err.message : 'Échec',
                              );
                            } finally {
                              setGenBusyId(null);
                            }
                          }}
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
            {remainingHistoryCount > 0 && (
              <div className="mt-2 flex justify-center">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 text-[11px]"
                  onClick={() =>
                    setHistoryVisibleCount((v) => v + INITIAL_HISTORY_VISIBLE)
                  }
                >
                  Voir plus ({remainingHistoryCount})
                </Button>
              </div>
            )}
          </div>
        )}

        <p className="text-[10px] text-muted-foreground">
          {video.provider ? `Fournisseur : ${video.provider}` : 'Provider par défaut'}
        </p>
      </CardContent>
    </Card>
  );
}

/**
 * Compact pill-group to pick the video duration. The list of options is
 * provider-aware (filtered to the active provider's durationRange) — Kling
 * caps at 10s, Grok Imagine ships 1–15s, etc.
 *
 * Highlights the value the dialogue estimator recommends so the user has
 * a sane default without having to learn the math.
 */
function DurationPicker({
  value,
  durations,
  estimatedSeconds,
  onChange,
  disabled,
}: {
  value: number;
  durations: readonly number[];
  estimatedSeconds: number;
  onChange: (v: number) => void;
  disabled: boolean;
}) {
  return (
    <div className="flex items-center gap-1 rounded-md border bg-muted/20 p-0.5">
      {durations.map((d) => {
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
 * Downloads the rendered video to disk. Fetches as a Blob so cross-origin
 * provider URLs (Kling CDN, etc.) still trigger a real save dialog instead
 * of navigating away — the `download` attribute alone is ignored when the
 * response is cross-origin.
 */
function DownloadVideoButton({
  url,
  filename,
}: {
  url: string;
  filename: string;
}) {
  const [downloading, setDownloading] = useState(false);
  const handle = async () => {
    setDownloading(true);
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      const objectUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objectUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(objectUrl);
      toast.success('Vidéo téléchargée');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Téléchargement échoué');
    } finally {
      setDownloading(false);
    }
  };
  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      onClick={handle}
      disabled={downloading}
      className="h-7 px-2 text-[11px]"
      title="Télécharger la vidéo (.mp4)"
    >
      {downloading ? (
        <Spinner className="mr-1 size-3" />
      ) : (
        <Download className="mr-1 size-3" />
      )}
      Télécharger
    </Button>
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
  openingBeatSeconds,
  closingBeatSeconds,
}: {
  dialogue: string;
  videoDurationSeconds: number;
  openingBeatSeconds: number;
  closingBeatSeconds: number;
}) {
  const timeline = useMemo(
    () =>
      buildDialogueTimeline(dialogue, videoDurationSeconds, {
        openingBeatSeconds,
        closingBeatSeconds,
      }),
    [dialogue, videoDurationSeconds, openingBeatSeconds, closingBeatSeconds],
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

