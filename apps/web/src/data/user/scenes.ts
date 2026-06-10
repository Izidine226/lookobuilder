"use server";

/**
 * Scene-level server actions for the Projects feature.
 *
 * - getSceneEditView : load one scene's editable fields + project context.
 * - updateSceneAction : save action + dialogue + title.
 * - enrichSceneAction : LLM rewrites action+dialogue under the project's style.
 * - sequenceSceneAction : LLM aligns each dialogue line with an action beat.
 * - updateProjectStyleAction : project-level style picker.
 */

<<<<<<< HEAD
import { authActionClient } from "@/lib/safe-action";
import {
  holdCredits,
  InsufficientCreditsError,
} from "@/lib/credits/credit-service";
import { inngest } from "@/lib/inngest/client";
import {
  commitHold,
  refundHold,
} from "@/lib/credits/credit-service";
import {
  estimateImageCost,
  estimateVideoCost,
} from "@/lib/inngest/pricing";
import { recordUsage } from "@/lib/inngest/usage-tracker";
import { logger, newTraceId } from "@/lib/logging/logger";
import { createSupabaseClient } from "@/supabase-clients/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  getImageEditor,
  getVideoProvider,
  imageEditors,
  type ImageEditorId,
  listConfiguredImageEditors,
  type VideoProviderId,
  videoProviders,
} from "@/app/(app-pages)/storyboards/_domain/ai-registry";
import type { EditImageReference } from "@/app/(app-pages)/projects/_domain/image-editor";
import { compileSceneToOmni } from "@/app/(app-pages)/projects/_domain/omni-compiler";
import { compileScene } from "@/app/(app-pages)/projects/_domain/scene-compiler";
import type {
  CompilerCharacter,
  CompilerLocation,
} from "@/app/(app-pages)/projects/_domain/scene-compiler";
import { renderForNanoBanana } from "@/app/(app-pages)/projects/_domain/scene-image-renderers/nano-banana";
import { translateToEnglish } from "@/app/(app-pages)/projects/_domain/translate-to-english";
import {
  callGatewayChatForUser,
  generateJsonForUser,
} from "@/lib/credits/gateway-text";
=======
import type { EditImageReference } from "@/app/(app-pages)/projects/_domain/image-editor";
import { compileSceneToOmni } from "@/app/(app-pages)/projects/_domain/omni-compiler";
import type { PromptEnhancer } from "@/app/(app-pages)/projects/_domain/prompt-enhancer";
import { GeminiPromptEnhancer } from "@/app/(app-pages)/projects/_domain/providers/gemini-prompt-enhancer";
>>>>>>> 7db9430 (Améliore le pipeline de génération de scènes : export scene)
import { NanoBananaSceneImageGenerator } from "@/app/(app-pages)/projects/_domain/providers/nano-banana-scene-generator";
import { OpenAISceneImageGenerator } from "@/app/(app-pages)/projects/_domain/providers/openai-scene-generator";
import type {
  SceneImageGenerator,
  SceneKeyframeReference,
} from "@/app/(app-pages)/projects/_domain/scene-image-generator";
import { stylePresetById } from "@/app/(app-pages)/projects/_domain/style-presets";
<<<<<<< HEAD
import { denormalizeOmniForVideo } from "@/app/(app-pages)/projects/_domain/reposition-compiler";
=======
import { translateToEnglish } from "@/app/(app-pages)/projects/_domain/translate-to-english";
import {
  getImageEditor,
  getVideoProvider,
  type ImageEditorId,
  imageEditors,
  listConfiguredImageEditors,
  type VideoProviderId,
  videoProviders,
} from "@/app/(app-pages)/storyboards/_domain/ai-registry";
import { buildGrokPayloadPreview } from "@/app/(app-pages)/storyboards/_domain/providers/grok-imagine-video-generator";
>>>>>>> 7db9430 (Améliore le pipeline de génération de scènes : export scene)
import { logVideoGeneration } from "@/app/(app-pages)/storyboards/_domain/video-generation-logger";
import { authActionClient } from "@/lib/safe-action";
import { createSupabaseClient } from "@/supabase-clients/server";
import { GoogleGenAI, Type } from "@google/genai";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { revalidatePath } from "next/cache";
import { z } from "zod";

const MODEL = "gemini-2.5-flash";
/** Heavier model reserved for tasks where Flash is too lazy to follow
 *  nuanced instructions — currently the cross-zone scene rewrite (action +
 *  dialogue + camera plan together). Pro reasons through conflicting
 *  constraints (continuity rule vs explicit user instruction) instead of
 *  taking the shortcut of inverting the input. */
const MODEL_REASONING = "gemini-2.5-pro";

// ---------------------------------------------------------------------------
// Scene loader (used by /projects/[id]/scenes/[sceneId])
// ---------------------------------------------------------------------------

export interface SceneEditViewCharacter {
  id: string;
  name: string;
  description: string;
  imageUrl: string | null;
  visualDescriptor: string | null;
  /** Set when the character has been pushed to the Kling Element Library
   *  — surfaces in the AssetReferenceModal as a "synced / unlink" state. */
  klingElementId?: string | null;
}

export interface SceneEditViewLocation {
  id: string;
  name: string;
  description: string;
  imageUrl: string | null;
  visualDescriptor: string | null;
  klingElementId?: string | null;
}

export type SceneVideoStatus =
  | "idle"
  | "queued"
  | "processing"
  | "ready"
  | "error";

export interface SceneEditViewVideoState {
  status: SceneVideoStatus;
  url: string | null;
  provider: string | null;
  jobId: string | null;
  error: string | null;
  /** Language for lip-sync and deciding whether to skip translation ('en', 'fr'). */
  language: string;
  /** Duration in seconds the user picked at submit time. Drives the
   *  subtitle (SRT/VTT) timeline so the cues align with the audio. */
  durationSeconds: number | null;
  /** Optional trim window. When non-null, the player clamps to
   *  [trimStart, trimEnd] and downstream consumers (subtitle export,
   *  last-frame extraction) treat trimEnd as the effective end. */
  trimStart: number | null;
  trimEnd: number | null;
}

/** One finished clip in the per-scene history + project-wide catalog. */
export interface SceneVideoGenerationItem {
  id: string;
  videoUrl: string;
  provider: string | null;
  jobId: string | null;
  durationSeconds: number | null;
  createdAt: string;
}

export type SceneImageStatus = "idle" | "generating" | "ready" | "error";

export interface SceneImageVariant {
  url: string;
  createdAt: number;
}

export interface SceneEditViewImageState {
  status: SceneImageStatus;
  selectedUrl: string | null;
  variants: SceneImageVariant[];
  error: string | null;
  /** Free-form visual hints the user wants the IA to apply on top of
   *  the action / dialogue. Persisted per scene to survive re-rolls. */
  hint: string;
}

/** Which keyframe a generation/import/selection targets. */
export type SceneFrame = "start" | "end";

export interface EpisodeSceneRef {
  id: string;
  title: string;
  /** 1-based ordinal in the episode. */
  order: number;
  /** Selected start-frame URL — used as the sidebar thumbnail. */
  imageUrl: string | null;
  /** Final video URL (Phase 2) when ready — exposed so the next scene can
   *  reuse the last frame as its own start frame for visual continuity. */
  videoUrl: string | null;
  /** User-set trim end (seconds) on this scene's video, when applicable.
   *  When the next scene re-uses this scene's "last frame", we extract
   *  the frame at this timestamp instead of the file's actual duration. */
  videoTrimEnd: number | null;
  /** True when Phase 2 has produced a video for this scene. */
  hasVideo: boolean;
  /** Last spoken line, parsed from the scene's dialogue. Lets the next
   *  scene's editor surface "who must answer / relaunch" without a fetch. */
  lastSpeaker: string | null;
  lastLine: string | null;
  /** Compact camera-plan snippet (one line). Shown in the next scene's
   *  Adapter panel so the user sees what the AI uses as continuity context. */
  actionPlanShort: string | null;
}

export interface SceneEditView {
  projectId: string;
  projectStyle: string;
  episodeTitle: string;
  scene: {
    id: string;
    title: string;
    action: string;
    dialogue: string;
    /** Free-text camera plan that drives the Kling motion prompt. */
    actionPlan: string;
    /** Silent hold reserved at the very start of the scene, in seconds. */
    openingBeatSeconds: number;
    /** Silent hold reserved at the very end of the scene, in seconds. */
    closingBeatSeconds: number;
  };
  /** All scenes of the same episode, in order. Drives prev/next nav. */
  episodeScenes: EpisodeSceneRef[];
  /** Project-level cast available for Omni element/image slot allocation. */
  characters: SceneEditViewCharacter[];
  /** Project-level locations available as visual references. */
  locations: SceneEditViewLocation[];
  /** Opening frame (fed to Kling as `image`). */
  startImage: SceneEditViewImageState;
  /** Closing frame (fed to Kling as `image_tail`). */
  endImage: SceneEditViewImageState;
  /** Video state — drives the Vidéo panel (Phase 2 / Kling). */
  video: SceneEditViewVideoState;
  /** Prior renders for this scene (newest first). */
  videoGenerations: SceneVideoGenerationItem[];
}

const FRAME_COLS = {
  start: {
    url: "start_image_url",
    status: "start_image_status",
    variants: "start_image_variants",
    hint: "start_image_hint",
    error: "start_image_error",
  },
  end: {
    url: "end_image_url",
    status: "end_image_status",
    variants: "end_image_variants",
    hint: "end_image_hint",
    error: "end_image_error",
  },
} as const;

/**
 * Rough token estimate for prompt-budget monitoring. Uses the GPT/Gemini
 * heuristic of ~4 chars per token for English — accurate enough to flag
 * an over-budget Kling prompt (best-practice ceiling = 500 tokens).
 */
function estimateTokenCount(text: string): number {
  if (!text) return 0;
  return Math.ceil(text.length / 4);
}

// Kling Omni hard-fails above 2500 chars (`prompt: size must be between 0 and 2500`).
// Keep a small safety margin for provider-side substitutions.
const KLING_OMNI_PROMPT_MAX_CHARS = 2400;

function trimPromptForKlingOmni(raw: string): string {
  const text = raw.trim();
  if (text.length <= KLING_OMNI_PROMPT_MAX_CHARS) return text;
  const clipped = text.slice(0, KLING_OMNI_PROMPT_MAX_CHARS);
  const lastBoundary = Math.max(
    clipped.lastIndexOf("\n"),
    clipped.lastIndexOf(". "),
    clipped.lastIndexOf("! "),
    clipped.lastIndexOf("? ")
  );
  if (lastBoundary > 1200) return clipped.slice(0, lastBoundary + 1).trim();
  return clipped.trim();
}

/**
 * Clamp a beat value to the DB CHECK range (0 to 3s) and round to 1 decimal,
 * with a soft cap at 2s for AI-generated values (humans can override up to 3s
 * directly via the slider, but the LLM doesn't get to push that far).
 */
function clampBeat(value: number | null | undefined): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.round(Math.min(n, 2) * 10) / 10;
}

function sanitizeFilePart(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .toLowerCase();
}

function extractJobIdFromGrokPayloadLog(content: string): string | null {
  const m = content.match(/\*\*Job ID\s*:\*\*\s*`([^`]+)`/m);
  return m?.[1] ?? null;
}

function extractPromptOriginal(content: string): string {
  const m = content.match(/## Prompt original[\s\S]*?```[\r\n]([\s\S]*?)```/m);
  if (!m?.[1]) throw new Error("Bloc 'Prompt original' introuvable.");
  return m[1].trim();
}

function extractPromptSubstituted(content: string): string {
  const m = content.match(/## Prompt substitué[\s\S]*?```[\r\n]([\s\S]*?)```/m);
  if (!m?.[1]) throw new Error("Bloc 'Prompt substitué' introuvable.");
  return m[1].trim();
}

function extractBodyJson(content: string): string {
  const m = content.match(
    /## Body JSON exact[\s\S]*?```json[\r\n]([\s\S]*?)```/m
  );
  if (!m?.[1]) throw new Error("Bloc 'Body JSON exact' introuvable.");
  return m[1].trim();
}

async function buildEpisodeGrokPromptsExport(
  supabase: Awaited<ReturnType<typeof createSupabaseClient>>,
  parsedInput: { episodeId: string; projectId: string }
): Promise<{
  filename: string;
  content: string;
  exportedCount: number;
  skippedCount: number;
}> {
  const { data: episode, error: epErr } = await supabase
    .from("episodes")
    .select("id, title, order_index, series_id")
    .eq("id", parsedInput.episodeId)
    .maybeSingle();
  if (epErr) throw new Error(epErr.message);
  if (!episode) throw new Error("Épisode introuvable.");
  if (episode.series_id !== parsedInput.projectId) {
    throw new Error("Le projectId ne correspond pas à cet épisode.");
  }

  const { data: scenes, error: scenesErr } = await supabase
    .from("scenes")
    // biome-ignore lint/suspicious/noExplicitAny: order_index pending sync
    .select("id, title, order_index" as any)
    // biome-ignore lint/suspicious/noExplicitAny: episode_id pending sync
    .eq("episode_id" as any, parsedInput.episodeId)
    // biome-ignore lint/suspicious/noExplicitAny: order_index pending sync
    .order("order_index" as any, { ascending: true })
    .order("created_at", { ascending: true });
  if (scenesErr) throw new Error(scenesErr.message);
  // biome-ignore lint/suspicious/noExplicitAny: select is casted as any
  const sceneRows = (scenes ?? []) as any[];
  if (sceneRows.length === 0) {
    throw new Error("Aucune scène dans cet épisode.");
  }

  const sceneIds = sceneRows.map((s) => s.id as string);
  const { data: gens, error: gensErr } = await supabase
    .from("scene_video_generations")
    .select("scene_id, video_job_id, video_provider, created_at")
    .eq("series_id", parsedInput.projectId)
    .eq("video_provider", "grok-imagine")
    .in("scene_id", sceneIds)
    .order("created_at", { ascending: false });
  if (gensErr) throw new Error(gensErr.message);
  if (!gens || gens.length === 0) {
    throw new Error("Aucune génération Grok trouvée pour cet épisode.");
  }

  const latestGrokByScene = new Map<
    string,
    { jobId: string; createdAt: string | null }
  >();
  for (const g of gens) {
    if (!g.video_job_id) continue;
    if (!latestGrokByScene.has(g.scene_id)) {
      latestGrokByScene.set(g.scene_id, {
        jobId: g.video_job_id,
        createdAt: g.created_at ?? null,
      });
    }
  }

  if (latestGrokByScene.size === 0) {
    throw new Error("Aucun job_id Grok exploitable trouvé pour cet épisode.");
  }

  const candidateLogDirs = process.env.VIDEO_GEN_LOG_DIR
    ? [process.env.VIDEO_GEN_LOG_DIR]
    : [
        join(process.cwd(), "logs", "video-generations"),
        join(process.cwd(), "apps", "web", "logs", "video-generations"),
      ];
  let logDir: string | null = null;
  let payloadFiles: string[] = [];
  for (const dir of candidateLogDirs) {
    try {
      const allFiles = await readdir(dir);
      const files = allFiles
        .filter((f) => f.endsWith("_grok-payload.md"))
        .sort()
        .reverse();
      if (files.length > 0) {
        logDir = dir;
        payloadFiles = files;
        break;
      }
    } catch {
      // Try next candidate directory.
    }
  }
  if (!logDir || payloadFiles.length === 0) {
    throw new Error(
      `Aucun fichier *_grok-payload.md trouvé. Dossiers testés: ${candidateLogDirs.join(
        ", "
      )}`
    );
  }

  const lines: string[] = [];
  lines.push(`# Export prompts Grok — épisode ${episode.order_index}`);
  lines.push("");
  lines.push(`- Project ID: \`${parsedInput.projectId}\``);
  lines.push(`- Episode ID: \`${parsedInput.episodeId}\``);
  lines.push(`- Episode: ${episode.title ?? `Épisode ${episode.order_index}`}`);
  lines.push(`- Généré le: ${new Date().toISOString()}`);
  lines.push("");
  lines.push("---");
  lines.push("");

  let exportedCount = 0;
  let skippedCount = 0;

  for (const scene of sceneRows) {
    const grok = latestGrokByScene.get(scene.id);
    const sceneTitle = (scene.title ?? "").trim() || `Scène ${scene.order_index}`;

    if (!grok) {
      skippedCount++;
      lines.push(`## Scène ${scene.order_index} — ${sceneTitle}`);
      lines.push("");
      lines.push("_Aucun job Grok enregistré pour cette scène._");
      lines.push("");
      continue;
    }

    const jobPrefix = grok.jobId.slice(0, 8);
    const candidate = payloadFiles.find((f) =>
      f.includes(`_${jobPrefix}_grok-payload.md`)
    );
    if (!candidate) {
      skippedCount++;
      lines.push(`## Scène ${scene.order_index} — ${sceneTitle}`);
      lines.push("");
      lines.push(`- Job ID: \`${grok.jobId}\``);
      lines.push("_Log payload introuvable sur disque pour ce job._");
      lines.push("");
      continue;
    }

    const payloadPath = join(logDir, candidate);
    const payloadMd = await readFile(payloadPath, "utf8");
    const logJobId = extractJobIdFromGrokPayloadLog(payloadMd);
    if (logJobId && logJobId !== grok.jobId) {
      skippedCount++;
      lines.push(`## Scène ${scene.order_index} — ${sceneTitle}`);
      lines.push("");
      lines.push(`- Job ID attendu: \`${grok.jobId}\``);
      lines.push(`- Job ID lu: \`${logJobId}\``);
      lines.push("_Mismatch jobId, log ignoré._");
      lines.push("");
      continue;
    }

    const original = extractPromptOriginal(payloadMd);
    const substituted = extractPromptSubstituted(payloadMd);
    const bodyJson = extractBodyJson(payloadMd);

    lines.push(`## Scène ${scene.order_index} — ${sceneTitle}`);
    lines.push("");
    lines.push(`- Scene ID: \`${scene.id}\``);
    lines.push(`- Job ID: \`${grok.jobId}\``);
    lines.push(`- Logged at: ${grok.createdAt ?? "inconnu"}`);
    lines.push(`- Fichier: \`${candidate}\``);
    lines.push("");
    lines.push("### Prompt original");
    lines.push("");
    lines.push("```");
    lines.push(original);
    lines.push("```");
    lines.push("");
    lines.push("### Prompt substitué (envoyé à xAI)");
    lines.push("");
    lines.push("```");
    lines.push(substituted);
    lines.push("```");
    lines.push("");
    lines.push("### Body JSON exact");
    lines.push("");
    lines.push("```json");
    lines.push(bodyJson);
    lines.push("```");
    lines.push("");
    lines.push("---");
    lines.push("");

    exportedCount++;
  }

  if (exportedCount === 0) {
    throw new Error("Aucun prompt Grok exportable trouvé pour cet épisode.");
  }

  const epSlug = sanitizeFilePart(episode.title ?? `episode_${episode.order_index}`);
  const filename = `episode_${String(episode.order_index).padStart(
    3,
    "0"
  )}_${epSlug}_grok-prompts.md`;
  const content = lines.join("\n");

  return {
    filename,
    content,
    exportedCount,
    skippedCount,
  };
}

/**
 * Parse the LAST `Speaker — line` row out of a free-form dialogue blob.
 * Tolerant to em-dash (—), en-dash (–), hyphen (-), or "—" written as `--`.
 * Returns nulls when the dialogue is empty or unparseable.
 */
function parseLastDialogueLine(dialogue: string): {
  speaker: string | null;
  line: string | null;
} {
  if (!dialogue.trim()) return { speaker: null, line: null };
  const lines = dialogue
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i--) {
    const m = lines[i].match(/^(?<speaker>[^—–\-]+?)\s*[—–\-]+\s*(?<line>.+)$/);
    if (m?.groups) {
      return {
        speaker: m.groups.speaker.trim(),
        line: m.groups.line.trim(),
      };
    }
  }
  // Fallback: if no "Name — line" structure, return the last non-empty line
  // as the "line" with no speaker attribution.
  return {
    speaker: null,
    line: lines[lines.length - 1] ?? null,
  };
}

// biome-ignore lint/suspicious/noExplicitAny: untyped jsonb
function readVariants(raw: any): SceneImageVariant[] {
  // biome-ignore lint/suspicious/noExplicitAny: untyped jsonb
  const arr: any[] = Array.isArray(raw) ? raw : [];
  return arr
    .filter((v) => typeof v?.url === "string")
    .map((v) => ({
      url: v.url,
      createdAt: typeof v.createdAt === "number" ? v.createdAt : Date.now(),
    }));
}

// biome-ignore lint/suspicious/noExplicitAny: untyped row
function readFrameState(row: any, frame: SceneFrame): SceneEditViewImageState {
  const c = FRAME_COLS[frame];
  return {
    status: (row[c.status] ?? "idle") as SceneImageStatus,
    selectedUrl: row[c.url] ?? null,
    variants: readVariants(row[c.variants]),
    error: row[c.error] ?? null,
    hint: typeof row[c.hint] === "string" ? row[c.hint] : "",
  };
}

export async function getSceneEditView(
  sceneId: string
): Promise<SceneEditView | null> {
  const supabase = await createSupabaseClient();
  const { data, error } = await supabase
    .from("scenes")
    // biome-ignore lint/suspicious/noExplicitAny: action/dialogue/image/video cols
    .select(
      `id, title, action, dialogue, action_plan, opening_beat_seconds, closing_beat_seconds, series_id, episode_id,
       start_image_url, start_image_status, start_image_variants, start_image_error, start_image_hint,
       end_image_url, end_image_status, end_image_variants, end_image_error, end_image_hint,
       video_url, video_status, video_provider, video_job_id, video_error, video_duration_seconds, video_start_seconds, video_end_seconds, video_language,
       series:series(style),
       episode:episodes(title)` as any
    )
    .eq("id", sceneId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  // biome-ignore lint/suspicious/noExplicitAny: untyped row
  const row = data as any;

  // Fetch the project's character + location catalogs so the editor can
  // surface them via @-mention autocomplete and the library panel.
  // Also fetch sibling scenes in the same episode for prev/next navigation.
  const [charsRes, locsRes, episodeScenesRes, videoGenRes] = await Promise.all([
    supabase
      .from("characters")
      // biome-ignore lint/suspicious/noExplicitAny: image_url + kling_element_id not yet in narrow type
      .select(
        "id, name, description, image_url, kling_element_id, visual_descriptor" as any
      )
      .eq("series_id", row.series_id)
      .order("created_at", { ascending: true })
      .limit(50),
    supabase
      .from("locations")
      // biome-ignore lint/suspicious/noExplicitAny: image_url + kling_element_id not yet in narrow type
      .select(
        "id, name, description, image_url, kling_element_id, visual_descriptor" as any
      )
      .eq("series_id", row.series_id)
      .order("created_at", { ascending: true })
      .limit(50),
    // Sibling scenes of the same episode — feed the prev/next nav AND the
    // left-side scene-nav sidebar (thumbnails per scene).
    supabase
      .from("scenes")
      // biome-ignore lint/suspicious/noExplicitAny: image_url + video_url + order_index pending sync
      .select(
        "id, title, created_at, start_image_url, video_url, video_end_seconds, order_index, dialogue, action_plan" as any
      )
      // biome-ignore lint/suspicious/noExplicitAny: episode_id pending sync
      .eq("episode_id" as any, row.episode_id)
      // biome-ignore lint/suspicious/noExplicitAny: order_index pending sync
      .order("order_index" as any, { ascending: true })
      .order("created_at", { ascending: true }),
    supabase
      .from("scene_video_generations")
      .select(
        "id, video_url, video_provider, video_job_id, duration_seconds, created_at"
      )
      .eq("scene_id", sceneId)
      .order("created_at", { ascending: false })
      .limit(80),
  ]);

  // biome-ignore lint/suspicious/noExplicitAny: untyped row mapping
  const episodeScenes: EpisodeSceneRef[] = (
    (episodeScenesRes?.data ?? []) as any[]
  ).map((s, i) => {
    const lastDialogue = parseLastDialogueLine(
      typeof s.dialogue === "string" ? s.dialogue : ""
    );
    const planRaw =
      typeof s.action_plan === "string" ? s.action_plan.trim() : "";
    // Compact: keep at most the first sentence (or 140 chars), useful as
    // an at-a-glance "where the camera was" summary.
    const planShort = planRaw
      ? planRaw.split(/(?<=[.!?])\s+/)[0].slice(0, 140)
      : null;
    return {
      id: s.id as string,
      title: (s.title as string) ?? `Scène ${i + 1}`,
      order: i + 1,
      imageUrl: (s.start_image_url as string | null | undefined) ?? null,
      videoUrl: (s.video_url as string | null | undefined) ?? null,
      videoTrimEnd:
        s.video_end_seconds === null || s.video_end_seconds === undefined
          ? null
          : Number(s.video_end_seconds),
      hasVideo: Boolean(s.video_url),
      lastSpeaker: lastDialogue.speaker,
      lastLine: lastDialogue.line,
      actionPlanShort: planShort,
    };
  });

  // biome-ignore lint/suspicious/noExplicitAny: untyped row mapping
  const characters: SceneEditViewCharacter[] = (
    (charsRes.data ?? []) as any[]
  ).map((c) => ({
    id: c.id,
    name: c.name,
    description: c.description ?? "",
    imageUrl: c.image_url ?? null,
    visualDescriptor: c.visual_descriptor ?? null,
    klingElementId: c.kling_element_id ? String(c.kling_element_id) : null,
  }));

  // biome-ignore lint/suspicious/noExplicitAny: untyped row mapping
  const locations: SceneEditViewLocation[] = (
    (locsRes.data ?? []) as any[]
  ).map((l) => ({
    id: l.id,
    name: l.name,
    description: l.description ?? "",
    imageUrl: l.image_url ?? null,
    visualDescriptor: l.visual_descriptor ?? null,
    klingElementId: l.kling_element_id ? String(l.kling_element_id) : null,
  }));

  if (videoGenRes.error) throw new Error(videoGenRes.error.message);
  const videoGenerations: SceneVideoGenerationItem[] = (
    (videoGenRes.data ?? []) as Array<{
      id: string;
      video_url: string;
      video_provider: string | null;
      video_job_id: string | null;
      duration_seconds: number | null;
      created_at: string;
    }>
  ).map((g) => ({
    id: g.id,
    videoUrl: g.video_url,
    provider: g.video_provider,
    jobId: g.video_job_id,
    durationSeconds:
      typeof g.duration_seconds === "number" ? g.duration_seconds : null,
    createdAt: g.created_at,
  }));

  return {
    projectId: row.series_id,
    projectStyle: row.series?.style ?? "natural",
    episodeTitle: row.episode?.title ?? "",
    scene: {
      id: row.id,
      title: row.title ?? "",
      action: row.action ?? "",
      dialogue: row.dialogue ?? "",
      actionPlan: typeof row.action_plan === "string" ? row.action_plan : "",
      openingBeatSeconds: Number(row.opening_beat_seconds ?? 0) || 0,
      closingBeatSeconds: Number(row.closing_beat_seconds ?? 0) || 0,
    },
    episodeScenes,
    characters,
    locations,
    startImage: readFrameState(row, "start"),
    endImage: readFrameState(row, "end"),
    video: {
      status: (row.video_status ?? "idle") as SceneVideoStatus,
      url: row.video_url ?? null,
      provider: row.video_provider ?? null,
      jobId: row.video_job_id ?? null,
      error: row.video_error ?? null,
      language: row.video_language ?? "en",
      durationSeconds:
        typeof row.video_duration_seconds === "number"
          ? row.video_duration_seconds
          : null,
      trimStart:
        row.video_start_seconds === null ||
        row.video_start_seconds === undefined
          ? null
          : Number(row.video_start_seconds),
      trimEnd:
        row.video_end_seconds === null || row.video_end_seconds === undefined
          ? null
          : Number(row.video_end_seconds),
    },
    videoGenerations,
  };
}

// ---------------------------------------------------------------------------
// Update scene
// ---------------------------------------------------------------------------

export const updateSceneAction = authActionClient
  .schema(
    z.object({
      id: z.string().uuid(),
      projectId: z.string().uuid(),
      title: z.string().min(1).max(200).optional(),
      action: z.string().optional(),
      dialogue: z.string().optional(),
      actionPlan: z.string().optional(),
      openingBeatSeconds: z.number().min(0).max(3).optional(),
      closingBeatSeconds: z.number().min(0).max(3).optional(),
      videoLanguage: z.string().optional(),
    })
  )
  .action(async ({ parsedInput }) => {
    const supabase = await createSupabaseClient();
    const patch: Record<string, string | number> = {};
    if (parsedInput.title !== undefined) patch.title = parsedInput.title;
    if (parsedInput.action !== undefined) patch.action = parsedInput.action;
    if (parsedInput.dialogue !== undefined)
      patch.dialogue = parsedInput.dialogue;
    if (parsedInput.actionPlan !== undefined)
      patch.action_plan = parsedInput.actionPlan;
    if (parsedInput.openingBeatSeconds !== undefined)
      patch.opening_beat_seconds = parsedInput.openingBeatSeconds;
    if (parsedInput.closingBeatSeconds !== undefined)
      patch.closing_beat_seconds = parsedInput.closingBeatSeconds;
    if (parsedInput.videoLanguage !== undefined)
      patch.video_language = parsedInput.videoLanguage;
    const { error } = await supabase
      .from("scenes")
      // biome-ignore lint/suspicious/noExplicitAny: column types pending sync
      .update(patch as any)
      .eq("id", parsedInput.id);
    if (error) throw new Error(error.message);
    revalidatePath(`/projects/${parsedInput.projectId}`);
    revalidatePath(
      `/projects/${parsedInput.projectId}/scenes/${parsedInput.id}`
    );
    return { id: parsedInput.id };
  });

// ---------------------------------------------------------------------------
// Update project style
// ---------------------------------------------------------------------------

export const updateProjectStyleAction = authActionClient
  .schema(z.object({ projectId: z.string().uuid(), style: z.string() }))
  .action(async ({ parsedInput }) => {
    const supabase = await createSupabaseClient();
    const { error } = await supabase
      .from("series")
      // biome-ignore lint/suspicious/noExplicitAny: style column pending types
      .update({ style: parsedInput.style } as any)
      .eq("id", parsedInput.projectId);
    if (error) throw new Error(error.message);
    revalidatePath(`/projects/${parsedInput.projectId}`);
    return { id: parsedInput.projectId };
  });

// ---------------------------------------------------------------------------
// Enrich scene with style — rewrites action+dialogue keeping the substance.
// ---------------------------------------------------------------------------

export const enrichSceneAction = authActionClient
  .schema(
    z.object({
      sceneId: z.string().uuid(),
      action: z.string(),
      dialogue: z.string(),
      styleId: z.string(),
    })
  )
  .action(async ({ parsedInput, ctx }) => {
    const style = stylePresetById(parsedInput.styleId);
    if (!style) throw new Error(`Style inconnu : ${parsedInput.styleId}`);

    const systemInstruction = [
      "Tu es script-doctor. Tu reçois l'action et le dialogue d'une scène et tu les RÉÉCRIS dans le style imposé.",
      "",
      "=== Règle de fidélité ===",
      "Tu dois préserver STRICTEMENT le contenu narratif fourni :",
      "  - Mêmes personnages présents.",
      "  - Mêmes événements (qui fait quoi, dans quel ordre).",
      "  - Mêmes répliques en termes de SENS — tu peux reformuler le ton, jamais inverser le propos.",
      "  - Si un détail n'est pas fourni, ne l'invente pas.",
      "",
      "=== Style à appliquer ===",
      style.prompt,
      "",
      'Retourne un objet JSON avec deux champs : "action" (le bloc d\'action réécrit) et "dialogue" (les répliques réécrites, format "Nom — réplique" une par ligne).',
    ].join("\n");

    const userMessage = [
      "Action actuelle :",
      parsedInput.action || "(vide)",
      "",
      "Dialogue actuel :",
      parsedInput.dialogue || "(vide)",
    ].join("\n");

    try {
      const parsed = await generateJsonForUser<{
        action: string;
        dialogue: string;
      }>({
        userId: ctx.userId,
        feature: "enrich_scene",
        scope: { scene_id: parsedInput.sceneId },
        request: {
          model: MODEL,
          systemInstruction,
          userMessage,
          temperature: 0.3,
          jsonSchema: {
            name: "EnrichedScene",
            schema: {
              type: "object",
              additionalProperties: false,
              required: ["action", "dialogue"],
              properties: {
                action: { type: "string" },
                dialogue: { type: "string" },
              },
            },
          },
        },
      });
      return parsed;
    } catch (err) {
      throw new Error(
        `Enrichissement échoué : ${
          err instanceof Error ? err.message : "erreur"
        }`
      );
    }
  });

// ---------------------------------------------------------------------------
// Adapt scene with user prompt — free-form rewrite. The user types what
// they want changed ("rends Marie plus hésitante", "raccourcis le dialogue
// pour tenir en 5s", "commence par une question"...) and the LLM rewrites
// action+dialogue accordingly, preserving the cast and the canonical events.
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Translate-to-English helper exposed as a server action — used by the
// OmniPromptPanel preview so the user can see the EXACT prompt that will be
// shipped to Nano Banana / Kling. Same translator the animate / generate
// actions use; tags are preserved verbatim.
// ---------------------------------------------------------------------------

export const translatePromptAction = authActionClient
  .schema(z.object({ text: z.string().min(1).max(20_000) }))
  .action(async ({ parsedInput, ctx }) => {
    const translated = await translateToEnglish(ctx.userId, parsedInput.text);
    return { translated };
  });

export const adaptSceneAction = authActionClient
  .schema(
    z.object({
      sceneId: z.string().uuid(),
      action: z.string(),
      dialogue: z.string(),
      /** What the user wants the rewrite to do. */
      prompt: z.string().min(1),
      styleId: z.string(),
      /** Current camera plan, fed in so the rewrite can keep it in sync. */
      actionPlan: z.string().optional(),
      /** Cast names exposed to the LLM so the camera-plan rewrite uses
       *  @-mentions that resolve to real DB characters (avoids hallucinations). */
      cast: z.array(z.string()).default([]),
      /** Optional id of the previous scene. When provided, its action +
       *  dialogue + camera plan are loaded server-side and fed as context
       *  so the rewrite can pick up the "vibe" / narrative thread. */
      previousSceneId: z.string().uuid().optional(),
    })
  )
  .action(async ({ parsedInput, ctx }) => {
    const style = stylePresetById(parsedInput.styleId);

    // Pull the previous scene as context if the caller provided its id.
    // We deliberately load it server-side rather than trusting the client
    // to forward it — saves a round trip and avoids stale data.
    let previousContext = "";
    if (parsedInput.previousSceneId) {
      const supabase = await createSupabaseClient();
      const { data: prevRow } = await supabase
        .from("scenes")
        // biome-ignore lint/suspicious/noExplicitAny: cols pending sync
        .select("action, dialogue, action_plan, closing_beat_seconds" as any)
        .eq("id", parsedInput.previousSceneId)
        .maybeSingle();
      // biome-ignore lint/suspicious/noExplicitAny: untyped row
      const prev = prevRow as any;
      if (prev) {
        const prevClosingBeat = Number(prev.closing_beat_seconds ?? 0) || 0;
        previousContext = [
          "=== SCÈNE PRÉCÉDENTE (contexte, ne pas la réécrire) ===",
          "Action :",
          String(prev.action ?? "(vide)"),
          "",
          "Dialogue :",
          String(prev.dialogue ?? "(vide)"),
          prev.action_plan ? `\nPlan caméra :\n${prev.action_plan}` : "",
          prevClosingBeat > 0
            ? `\nTemps mort de fin de N-1 : ${prevClosingBeat}s (la scène précédente se termine sur un silence tenu — la scène courante peut enchaîner sans beat d'ouverture).`
            : "",
          "",
        ]
          .filter(Boolean)
          .join("\n");
      }
    }

    const systemInstruction = [
      "Tu es script-doctor + chef opérateur. Tu reçois l'ACTION, le DIALOGUE et le PLAN CAMÉRA d'une scène, plus une INSTRUCTION utilisateur. Tu RÉÉCRIS LES TROIS DE FAÇON COHÉRENTE.",
      "",
      "=== Principe directeur ===",
      "Cohérence totale entre les trois zones. À chaque instant, on doit pouvoir dire sans ambiguïté qui est visible, qui parle, qui réagit, qui est en hors-champ. Les trois (action, dialogue, plan caméra) racontent la même réalité sous trois angles. Si l'une est silencieuse sur un fait que les deux autres impliquent (qui est cadré, d'où vient la voix, qui réagit), tu rends ce fait explicite dans la zone qui manque.",
      "",
      "=== Hiérarchie des sources (du plus prioritaire au moins) ===",
      "  1) INSTRUCTION utilisateur (« Cadré au démarrage : @X », « Premier à parler : @Y », notes libres). C'est la VÉRITÉ TERRAIN : elle reflète ce qui s'est vraiment passé visuellement (la vidéo Kling peut avoir dérivé du script précédent, donc l'utilisateur corrige ici).",
      "  2) Scène précédente (contexte de continuité narrative). Sert de référence MAIS peut être contredite par l'instruction si la vidéo a dérivé.",
      "  3) Scène courante (ce que tu réécris). Tu peux y refondre librement.",
      "",
      "=== Règles ===",
      "  • Quand l'utilisateur désigne explicitement un cadré ou un premier locuteur, c'est NON NÉGOCIABLE — la scène courante DÉMARRE sur ce sujet, point. Toute règle de continuité avec N-1 qui contredirait ce choix est ÉCRASÉE par l'instruction utilisateur.",
      "  • Si l'instruction utilisateur fait que la scène courante DÉMARRE différemment du flux dialogique attendu après N-1, tu RÉÉCRIS le dialogue pour que ça fonctionne — même complètement. Tu n'inverses PAS bêtement les répliques existantes : tu écris des LIGNES NEUVES qui tiennent debout dans l'ordre demandé. La cohérence locale (intra-scène) prime sur la continuité parfaite avec N-1.",
      "  • Sans instruction explicite contraire : la scène courante démarre en raccord avec la fin de N-1 (sujet cadré, alternance dialogique). Mais dès que l'utilisateur précise autre chose, tu suis.",
      "  • COUVERTURE du dialogue par le plan caméra : le plan doit couvrir TOUS les tours de parole. Quand le locuteur change, décris le cut/contre-champ correspondant (ou justifie un hors-champ explicite). Pas de réplique orpheline sans cadrage assigné.",
      "  • Tu PRÉSERVES les personnages présents (n'introduis aucun personnage absent).",
      "  • Tu peux raccourcir, étendre, reformuler, RÉÉCRIRE des répliques. Quand la continuité exige un autre ordre, RÉÉCRIS le contenu pour qu'il ait du sens à sa nouvelle position. Le dialogue doit se lire de façon cohérente du début à la fin, comme un échange réel.",
      "  • Pas de psychologie superflue dans le plan caméra.",
      "",
      "=== Temps morts (beats de silence) ===",
      "Tu décides aussi du rythme entre les scènes via DEUX champs :",
      "  • openingBeatSeconds : silence tenu AVANT la première réplique (0 à 2.0s, par pas de 0.1).",
      "    - 0     = la scène démarre direct sur le dialogue (raccord serré).",
      "    - 0.5–1.0s = beat court : le perso entend ce qui vient d'être dit en N-1, encaisse, puis répond.",
      "    - 1.5–2.0s = beat long : moment lourd / révélation / silence dramatique avant de parler.",
      "  • closingBeatSeconds : silence tenu APRÈS la dernière réplique (0 à 2.0s, par pas de 0.1).",
      "    - 0     = coupe sèche pile sur la dernière syllabe (à éviter — ça enchaîne brutalement la scène suivante).",
      "    - 0.5–1.0s = laisse respirer la fin de scène, le regard, la réaction silencieuse.",
      "    - 1.5–2.0s = blackout dramaturgique / cliffhanger / fin d'acte.",
      "RÈGLE : si tu n'es pas sûr, mets 0.5 en closing par DÉFAUT (pour éviter les enchaînements brutaux). N'utilise 1.5–2.0 que si la scène le justifie narrativement.",
      "Si la scène précédente a déjà un closing beat important, NE redouble PAS avec un opening beat : 0 ou 0.3 suffit.",
      "",
      "=== Format de chaque champ ===",
      "  • action : prose narrative en français (ce qu'on voit à l'écran).",
      '  • dialogue : "Nom — réplique" par ligne. Pas de didascalies.',
      "  • actionPlan : 1 à 2 phrases courtes décrivant le découpage caméra. Préfixe TOUJOURS les noms de personnages avec @ (ex. : @Marie, @Paul). Une touche d'émotion par cadrage max. Pas de balises [GP], pas de markdown.",
      "  • openingBeatSeconds / closingBeatSeconds : nombres entre 0 et 2.0 (1 décimale).",
      "",
      style && style.id !== "natural"
        ? `Style à respecter dans le ton et le rythme :\n${style.prompt}`
        : "Ton naturel, conversationnel.",
      "",
      'Retourne un objet JSON avec cinq champs : "action", "dialogue", "actionPlan", "openingBeatSeconds", "closingBeatSeconds".',
    ].join("\n");

    const userMessage = [
      "=== INSTRUCTION ===",
      parsedInput.prompt,
      "",
      previousContext,
      "=== SCÈNE COURANTE (à réécrire) ===",
      "Action :",
      parsedInput.action || "(vide)",
      "",
      "Dialogue :",
      parsedInput.dialogue || "(vide)",
      "",
      "Plan caméra :",
      parsedInput.actionPlan?.trim() || "(vide)",
      "",
      `Cast disponible : ${parsedInput.cast.join(", ") || "(aucun)"}`,
    ]
      .filter(Boolean)
      .join("\n");

    console.log("\n=== [adaptSceneAction] REQUEST ===");
    console.log("— sceneId:", parsedInput.sceneId);
    console.log("— previousSceneId:", parsedInput.previousSceneId ?? "(none)");
    console.log("— cast:", parsedInput.cast);
    console.log("— SYSTEM INSTRUCTION:\n" + systemInstruction);
    console.log("— USER MESSAGE:\n" + userMessage);

    try {
      // Reasoning model: this rewrite must arbitrate between user
      // instruction, continuity rules, and dialogue logic — Flash
      // short-circuits to a lazy reorder.
      const parsed = await generateJsonForUser<{
        action: string;
        dialogue: string;
        actionPlan: string;
        openingBeatSeconds: number;
        closingBeatSeconds: number;
      }>({
        userId: ctx.userId,
        feature: "adapt_scene",
        scope: { scene_id: parsedInput.sceneId },
        request: {
          model: MODEL_REASONING,
          systemInstruction,
          userMessage,
          temperature: 0.3,
          jsonSchema: {
            name: "AdaptedScene",
            schema: {
              type: "object",
              additionalProperties: false,
              required: [
                "action",
                "dialogue",
                "actionPlan",
                "openingBeatSeconds",
                "closingBeatSeconds",
              ],
              properties: {
                action: { type: "string" },
                dialogue: { type: "string" },
                actionPlan: { type: "string" },
                openingBeatSeconds: { type: "number" },
                closingBeatSeconds: { type: "number" },
              },
            },
          },
        },
      });
      // Force @-prefix on cast names in the plan, in case the LLM forgot.
      parsed.actionPlan = ensureAtMentions(parsed.actionPlan, parsedInput.cast);
      parsed.openingBeatSeconds = clampBeat(parsed.openingBeatSeconds);
      parsed.closingBeatSeconds = clampBeat(parsed.closingBeatSeconds);
      console.log("\n=== [adaptSceneAction] RESPONSE ===");
      console.log("— action:\n" + parsed.action);
      console.log("— dialogue:\n" + parsed.dialogue);
      console.log("— actionPlan:\n" + parsed.actionPlan);
      console.log(
        `— beats: opening=${parsed.openingBeatSeconds}s closing=${parsed.closingBeatSeconds}s`
      );
      console.log("=== [adaptSceneAction] END ===\n");
      return parsed;
    } catch (err) {
      throw new Error(
        `Adaptation échouée : ${err instanceof Error ? err.message : "erreur"}`
      );
    }
  });

// ---------------------------------------------------------------------------
// Generate action plan — drafts the camera plan ("plan d'action") from the
// scene's action + dialogue + cast. Optional `notes` field lets the user
// flag inconsistencies / framing constraints ("Marie est en contre-jour",
// "le portefeuille est à gauche dans l'image de départ") that the LLM must
// respect. When the user already has a plan typed and re-runs, we pass
// that prior plan as a "current draft to refine, not replace from scratch".
// ---------------------------------------------------------------------------

/** One catalog entry that the plan generator may reference. Photos are
 *  optional but, when present, are fed multimodally so the LLM has visual
 *  context — important so it doesn't invent strangers when the names alone
 *  are ambiguous. */
const planCatalogEntrySchema = z.object({
  name: z.string().min(1),
  kind: z.enum(["character", "location"]),
  description: z.string().optional(),
  imageUrl: z.string().optional(),
});
export type PlanCatalogEntry = z.infer<typeof planCatalogEntrySchema>;

/** Resolved reference returned alongside the generated plan: lets the
 *  caller see exactly which catalog entry each @-mention pointed to. */
export interface PlanResolvedReference {
  /** The mention as it appears in the plan, including the @ prefix. */
  mention: string;
  name: string;
  kind: "character" | "location";
  imageUrl: string | null;
}

export const generateActionPlanAction = authActionClient
  .schema(
    z.object({
      action: z.string(),
      dialogue: z.string(),
      /** Legacy field — list of character names. Kept for backwards-compat.
       *  Prefer `catalog` which includes locations + visual refs. */
      cast: z.array(z.string()).default([]),
      /** Full project catalog (characters + locations) with their reference
       *  photos. When provided, it OVERRIDES `cast` and is fed multimodally
       *  to Gemini so the model has visual context — the @-mentions it
       *  emits are then strictly limited to these entries. */
      catalog: z.array(planCatalogEntrySchema).optional(),
      /** Optional: existing plan + free-form notes about inconsistencies. */
      currentPlan: z.string().optional(),
      styleId: z.string().optional(),
      /** Free-form instruction from the user when they hit the "Adapter"
       *  button (e.g. "garde l'ouverture sur Ibrahim, le dialogue commence
       *  par Zachary qui le regarde"). Highest priority in the rewrite. */
      userPrompt: z.string().optional(),
      /** When provided, the previous scene is loaded server-side and fed
       *  as continuity context (its action, dialogue, action_plan). Lets
       *  the LLM bridge the cut between scenes. */
      previousSceneId: z.string().uuid().optional(),
    })
  )
  .action(async ({ parsedInput, ctx }) => {
    const style = parsedInput.styleId
      ? stylePresetById(parsedInput.styleId)
      : null;

    // Pull the previous scene if requested. Server-side load avoids
    // trusting the client to forward a possibly-stale snapshot.
    let previousContext = "";
    if (parsedInput.previousSceneId) {
      const supabase = await createSupabaseClient();
      const { data: prevRow } = await supabase
        .from("scenes")
        // biome-ignore lint/suspicious/noExplicitAny: cols pending sync
        .select("action, dialogue, action_plan" as any)
        .eq("id", parsedInput.previousSceneId)
        .maybeSingle();
      // biome-ignore lint/suspicious/noExplicitAny: untyped row
      const prev = prevRow as any;
      if (prev) {
        previousContext = [
          "=== SCÈNE PRÉCÉDENTE (contexte, ne pas la réécrire) ===",
          "Action :",
          String(prev.action ?? "(vide)"),
          "",
          "Dialogue :",
          String(prev.dialogue ?? "(vide)"),
          prev.action_plan
            ? `\nPlan caméra précédent :\n${prev.action_plan}`
            : "",
          "",
        ]
          .filter(Boolean)
          .join("\n");
      }
    }

    // Build a strict catalog allowlist. The LLM is told to use ONLY these
    // names — no invented characters, no invented locations. We also feed
    // the photos multimodally below so it has visual context.
    const catalog = parsedInput.catalog ?? [];
    const charNames = catalog
      .filter((e) => e.kind === "character")
      .map((e) => e.name);
    const locNames = catalog
      .filter((e) => e.kind === "location")
      .map((e) => e.name);
    // Backwards-compat : when no `catalog` was provided, fall back to the
    // legacy `cast` (characters only, no photos).
    const allowedCharacterNames =
      charNames.length > 0 ? charNames : parsedInput.cast;

    const systemInstruction = [
      "Tu es chef opérateur + script-supervisor. Tu écris UN PLAN VIDÉO STRUCTURÉ qui transforme l'action et le dialogue de la scène en brief cinématographique exploitable par le moteur d'animation (Kling / Grok / Seedance).",
      "",
      "=== Format obligatoire ===",
      "Le champ \"actionPlan\" DOIT contenir exactement 5 sections, dans cet ordre, avec ces intitulés majuscules suivis d'un deux-points. Une ligne vide ENTRE deux sections, jamais à l'intérieur.",
      "",
      "CAMÉRA : <position et hauteur de la caméra, ce qu'elle regarde, cadrage (gros plan / plan moyen / plan large / champ-contrechamp), mouvement (statique / push-in / pan / traveling / dolly) et sa vitesse, transitions éventuelles entre 2-3 cadrages.>",
      "SUJETS : <qui est dans le cadre avec @mention, position (gauche / centre / droite), profondeur (premier plan / arrière-plan), pose, regard, sujet principal à suivre.>",
      "ACTION : <découpage temporel court — par blocs de quelques secondes (0-2s / 2-5s / …) : ce qui se passe à l'image. Une ligne par bloc. Garde-le fidèle à l'action écrite.>",
      "DIALOGUE : <MISE EN SCÈNE VOCALE uniquement — qui parle à quel bloc, qui écoute, qui réagit, lipsync sur quel sujet. NE RECOPIE PAS les répliques (elles seront injectées séparément dans le brief final). Quand personne ne parle, indique « silence » + l'action vocale ambiante (respiration, soupir, etc.).>",
      "LUMIÈRE : <style d'éclairage, intensité, couleur dominante, ambiance, source de lumière (jour / nuit / néons / fenêtre).>",
      "",
      "=== Règles de rédaction ===",
      "  • Chaque section tient en 1 à 3 phrases courtes maximum. Fragments descriptifs autorisés. Pas de paragraphes littéraires. IMPORTANT : sois concis — la totalité du plan ne doit pas dépasser 250 mots.",
      "  • OBLIGATOIRE : préfixe TOUJOURS chaque nom avec @ (ex. : @Marie, @Paul, @Restaurant). Jamais de nom nu. Le @ permet à l'éditeur de lier chaque mention à la photo de référence — sans @, la cohérence visuelle est cassée.",
      "  • Pas de balises [GP], pas de bullet points markdown, pas de titres en plus des 5 sections fixes. Pas de blocs de code.",
      "  • Une caméra = une direction physique. Si l'intention contient des contradictions géométriques (ex. « gros plan miroir » + « on voit la route » + « il regarde derrière »), résous-les dans la section CAMÉRA et indique brièvement le choix retenu.",
      "  • Reste fidèle à l'action écrite par l'utilisateur. N'invente pas d'événement non décrit.",
      "  • Mouvements caméra naturels — pas de zooms violents, pas de transitions brutales, sauf intention narrative explicite.",
      "",
      "=== CASTING STRICT ===",
      "Le projet a un casting fermé. Tu utilises EXCLUSIVEMENT les entrées listées ci-dessous, à l'orthographe exacte (avec accents). Tu ne crées PAS de nouveau personnage, PAS de nouveau lieu. Si l'action mentionne un rôle générique (ex. « le serveur », « le portier »), garde-le générique sans @ — il sera traité comme un figurant, pas comme une référence.",
      allowedCharacterNames.length > 0
        ? `  • Personnages disponibles (à préfixer @) : ${allowedCharacterNames
            .map((n) => `@${n}`)
            .join(", ")}`
        : "  • Aucun personnage au catalogue — n'utilise PAS de @ pour des personnes.",
      locNames.length > 0
        ? `  • Lieux disponibles (à préfixer @) : ${locNames
            .map((n) => `@${n}`)
            .join(", ")}`
        : "  • Aucun lieu au catalogue — décris le lieu en prose sans @.",
      catalog.some((e) => e.imageUrl)
        ? "  • Des photos de référence sont fournies en pièces jointes — utilise-les pour comprendre à quoi ressemble chaque personnage / lieu et écrire un plan cohérent avec leur apparence."
        : "",
      "",
      "=== Priorités ===",
      "  • Si l'utilisateur fournit une INSTRUCTION (champ « Instruction »), elle est prioritaire — applique-la strictement (elle peut surcharger n'importe quelle section).",
      "  • Si la SCÈNE PRÉCÉDENTE est fournie, sers-t'en pour assurer la continuité visuelle (ouvrir sur le bon sujet, cohérence de lumière, raccord de regard). Tu NE LA RÉÉCRIS PAS.",
      "  • Si un PLAN ACTUEL est fourni, considère-le comme un point de départ à raffiner et à reformater dans les 5 sections, pas un texte à jeter.",
      "",
      style && style.id !== "natural"
        ? `Style à respecter dans le ton :\n${style.prompt}`
        : "Ton naturel, cinématographique.",
      "",
      "Retourne UNIQUEMENT le plan structuré en 5 sections — texte brut, sans JSON, sans balises markdown, sans introduction ni conclusion. Commence directement par «\u00a0CAMÉRA\u00a0:».",
    ]
      .filter(Boolean)
      .join("\n");

    const userMessage = [
      parsedInput.userPrompt?.trim()
        ? `=== INSTRUCTION UTILISATEUR (prioritaire) ===\n${parsedInput.userPrompt.trim()}\n`
        : "",
      previousContext,
      "=== SCÈNE COURANTE ===",
      "Action :",
      parsedInput.action || "(vide)",
      "",
      "Dialogue :",
      parsedInput.dialogue || "(vide)",
      "",
      `Cast disponible : ${parsedInput.cast.join(", ") || "(aucun)"}`,
      parsedInput.currentPlan?.trim()
        ? `\n=== PLAN ACTUEL (à raffiner) ===\n${parsedInput.currentPlan.trim()}`
        : "",
    ]
      .filter(Boolean)
      .join("\n");

    // Text-only prompt — no photos. Plan generation relies on names +
    // descriptions from the system prompt, not visual references. Sending
    // photos inline previously caused the request body to exceed the 10MB
    // Next.js server action limit (images were base64-encoded on client).
    const userParts: Array<{ text: string }> = [{ text: userMessage }];

    try {
      const response = await callGatewayChatForUser({
        userId: ctx.userId,
        feature: "generate_action_plan",
        request: {
          model: MODEL,
          temperature: 0.4,
          max_tokens: 2048,
          messages: [
            { role: "system", content: systemInstruction },
            { role: "user", content: userParts[0].text },
          ],
        },
      });
      const text = response.choices[0]?.message?.content ?? "";
      if (!text.trim()) throw new Error("Réponse vide.");
      const parsed = { actionPlan: text.trim() };
      // Post-process step 1 : force @-prefix on every catalog name that
      // appears in the plan (Gemini sometimes drops it).
      const allNames =
        catalog.length > 0 ? catalog.map((e) => e.name) : parsedInput.cast;
      parsed.actionPlan = ensureAtMentions(parsed.actionPlan, allNames);

      // Post-process step 2 : INTERPOLATION — for each @-mention in the
      // resulting plan, resolve to the exact catalog entry (by case-
      // insensitive name match). We surface unknown mentions in a warning
      // log so they're easy to spot, and we return the resolved set so
      // downstream callers can use the photo URL directly without re-
      // looking-it-up. This is what "the references must be linked" means
      // operationally — the plan becomes a structured pair (text + refs).
      const mentions = extractAtMentions(parsed.actionPlan);
      const resolved: PlanResolvedReference[] = [];
      const unknown: string[] = [];
      for (const m of mentions) {
        const target = catalog.find(
          (e) => e.name.toLowerCase() === m.toLowerCase()
        );
        if (target) {
          resolved.push({
            mention: `@${m}`,
            name: target.name,
            kind: target.kind,
            imageUrl: target.imageUrl ?? null,
          });
        } else {
          unknown.push(`@${m}`);
        }
      }
      if (unknown.length > 0) {
        console.warn(
          `[generateActionPlan] unresolved @-mentions (not in catalog): ${unknown.join(
            ", "
          )}. ` +
            `Allowed names were: ${
              catalog.map((c) => c.name).join(", ") || "(none)"
            }`
        );
      }
      console.log(
        `[generateActionPlan] resolved ${resolved.length} reference(s):`,
        resolved
          .map((r) => `${r.mention}→${r.kind}:${r.imageUrl ? "✓" : "✗ photo"}`)
          .join(", ") || "∅"
      );

      return {
        actionPlan: parsed.actionPlan,
        references: resolved,
        unresolvedMentions: unknown,
      };
    } catch (err) {
      throw new Error(
        `Génération du plan échouée : ${
          err instanceof Error ? err.message : "erreur"
        }`
      );
    }
  });

/**
 * Walk a free-text camera plan and prepend `@` to every bare cast-name
 * occurrence. Already-prefixed mentions are left alone (the regex skips
 * names already preceded by `@`). Cast list is processed longest-first
 * to avoid mangling compound names ("Anna Maria" before "Anna").
 */
function ensureAtMentions(text: string, cast: string[]): string {
  if (!text || cast.length === 0) return text;
  const sorted = [...cast]
    .filter((n) => n.trim().length > 0)
    .sort((a, b) => b.length - a.length);
  let out = text;
  for (const name of sorted) {
    const safe = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    // (?<![@\p{L}\p{N}_]) → not preceded by @ OR a letter/digit/underscore
    // (?![\p{L}\p{N}_])   → not followed by a letter/digit/underscore
    // The `u` flag enables Unicode property escapes so accented French
    // names (Éliott, Hervé, Aïcha, Renée…) match correctly.
    const re = new RegExp(
      `(?<![@\\p{L}\\p{N}_])${safe}(?![\\p{L}\\p{N}_])`,
      "giu"
    );
    out = out.replace(re, `@${name}`);
  }
  return out;
}

/**
 * Walks a generated plan and returns every distinct @-mention (without the
 * @ prefix), case-preserved as written. Used to resolve mentions back to
 * catalog entries so the caller gets a structured (text, references) pair.
 */
function extractAtMentions(text: string): string[] {
  if (!text) return [];
  const re = /@([\p{L}\p{N}_][\p{L}\p{N}_\- ]*?)(?=[\s.,;:!?'")\]}—–-]|$)/gu;
  const seen = new Set<string>();
  const out: string[] = [];
  for (const m of text.matchAll(re)) {
    const raw = m[1].trim().replace(/\s+$/, "");
    if (!raw) continue;
    const key = raw.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(raw);
  }
  return out;
}

/**
 * Decode any image URL into the inline_data shape Gemini expects. Same
 * helper used by the image editor — extracted here for reuse by the plan
 * generator (which feeds catalog photos multimodally).
 */
async function urlToInlineData(
  imageUrl: string
): Promise<{ mimeType: string; data: string } | null> {
  if (!imageUrl) return null;
  if (imageUrl.startsWith("data:")) {
    const match = imageUrl.match(/^data:([^;]+);base64,(.+)$/);
    if (!match) return null;
    return { mimeType: match[1], data: match[2] };
  }
  if (!/^https?:\/\//i.test(imageUrl)) return null;
  try {
    const res = await fetch(imageUrl);
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    const mimeType = res.headers.get("content-type") ?? "image/png";
    return { mimeType, data: buf.toString("base64") };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Move scene — swap with the immediate sibling above ("up") or below ("down")
// in the same episode. Used by the sidebar reorder buttons.
// ---------------------------------------------------------------------------

export const moveSceneAction = authActionClient
  .schema(
    z.object({
      sceneId: z.string().uuid(),
      direction: z.enum(["up", "down"]),
    })
  )
  .action(async ({ parsedInput }) => {
    const supabase = await createSupabaseClient();

    // Load the source scene + its order_index in the episode.
    const { data: srcRow, error: srcErr } = await supabase
      .from("scenes")
      // biome-ignore lint/suspicious/noExplicitAny: cols pending sync
      .select("id, episode_id, order_index, series_id" as any)
      .eq("id", parsedInput.sceneId)
      .maybeSingle();
    if (srcErr) throw new Error(srcErr.message);
    if (!srcRow) throw new Error("Scène introuvable.");
    // biome-ignore lint/suspicious/noExplicitAny: untyped row
    const src = srcRow as any;
    const srcOrder = (src.order_index as number) ?? 0;

    // Find the sibling we'll swap with — strictly the next neighbour in
    // the requested direction so a single click moves by 1 step.
    const { data: siblingRow } = await supabase
      .from("scenes")
      // biome-ignore lint/suspicious/noExplicitAny: cols pending sync
      .select("id, order_index" as any)
      // biome-ignore lint/suspicious/noExplicitAny: episode_id pending sync
      .eq("episode_id" as any, src.episode_id)
      [parsedInput.direction === "up" ? "lt" : "gt"](
        "order_index" as any,
        srcOrder
      )
      // biome-ignore lint/suspicious/noExplicitAny: order_index pending sync
      .order("order_index" as any, {
        ascending: parsedInput.direction === "down",
      })
      .limit(1)
      .maybeSingle();
    // biome-ignore lint/suspicious/noExplicitAny: untyped row
    const sibling = siblingRow as any;
    if (!sibling) {
      // Already at the edge — silent no-op so the UI doesn't error out.
      return { sceneId: parsedInput.sceneId, moved: false };
    }
    const siblingOrder = sibling.order_index as number;

    // Swap. Two-step to avoid colliding on a future unique index.
    await supabase
      .from("scenes")
      // biome-ignore lint/suspicious/noExplicitAny: cols
      .update({ order_index: -1 } as any)
      .eq("id", parsedInput.sceneId);
    await supabase
      .from("scenes")
      // biome-ignore lint/suspicious/noExplicitAny: cols
      .update({ order_index: srcOrder } as any)
      .eq("id", sibling.id);
    await supabase
      .from("scenes")
      // biome-ignore lint/suspicious/noExplicitAny: cols
      .update({ order_index: siblingOrder } as any)
      .eq("id", parsedInput.sceneId);

    revalidatePath(`/projects/${src.series_id}/scenes/${parsedInput.sceneId}`);
    revalidatePath(`/projects/${src.series_id}`);
    return { sceneId: parsedInput.sceneId, moved: true };
  });

// ---------------------------------------------------------------------------
// Split scene — when dialogue overflows Kling's 15s ceiling, cut at a line
// boundary and create a continuation scene right after this one in the same
// episode. Action stays on the first scene (it describes the same beat); the
// continuation scene starts with empty action and keeps the leftover dialogue.
// ---------------------------------------------------------------------------

/**
 * Inserts a brand-new (empty) scene right AFTER a given source scene in the
 * same episode. Every downstream scene's order_index is shifted +1 so the
 * new scene takes the slot directly after the source.
 *
 * Why this lives next to splitSceneAction: same shifting primitive, but
 * here we don't carve content out of an existing dialogue — we open a
 * fresh slot the user can write into.
 *
 * Input is just the source scene id; the action derives episode + project
 * server-side so the client never has to track the chain.
 */
/**
 * Persist the [start, end] trim window for a scene's video. Both bounds
 * are optional — null clears that side, restoring full playback.
 *
 * No re-encoding: we keep the original MP4 untouched and store a logical
 * window. Players, subtitle export, and last-frame extraction read these
 * fields and clamp to the window. A future server-side export step can
 * use ffmpeg to materialise a real cut from the same data.
 */
export const setSceneVideoTrimAction = authActionClient
  .schema(
    z.object({
      sceneId: z.string().uuid(),
      startSeconds: z.number().min(0).max(60).nullable().optional(),
      endSeconds: z.number().min(0.1).max(60).nullable().optional(),
    })
  )
  .action(async ({ parsedInput }) => {
    const supabase = await createSupabaseClient();
    if (
      typeof parsedInput.startSeconds === "number" &&
      typeof parsedInput.endSeconds === "number" &&
      parsedInput.endSeconds <= parsedInput.startSeconds
    ) {
      throw new Error("Le point de fin doit être après le point de départ.");
    }
    const patch: Record<string, number | null> = {};
    if (parsedInput.startSeconds !== undefined) {
      patch.video_start_seconds = parsedInput.startSeconds ?? null;
    }
    if (parsedInput.endSeconds !== undefined) {
      patch.video_end_seconds = parsedInput.endSeconds ?? null;
    }
    if (Object.keys(patch).length === 0) {
      return { ok: true };
    }
    const { error } = await supabase
      .from("scenes")
      // biome-ignore lint/suspicious/noExplicitAny: cols pending gen-types
      .update(patch as any)
      .eq("id", parsedInput.sceneId);
    if (error) throw new Error(`update trim: ${error.message}`);
    return { ok: true };
  });

/**
 * Hard-deletes a scene and compacts the episode's order_index so there is
 * no gap left behind. Returns the id of a sibling scene the caller can
 * navigate to (preferring the next one, falling back to the previous, then
 * to null when the episode becomes empty).
 *
 * Cascade : variants live in JSONB columns on the row itself, so deleting
 * the row removes them too. There are no FK children to clean up.
 */
export const deleteSceneAction = authActionClient
  .schema(
    z.object({
      sceneId: z.string().uuid(),
    })
  )
  .action(async ({ parsedInput }) => {
    const supabase = await createSupabaseClient();

    const { data: row, error } = await supabase
      .from("scenes")
      // biome-ignore lint/suspicious/noExplicitAny: cols pending gen-types
      .select("id, series_id, episode_id, order_index" as any)
      .eq("id", parsedInput.sceneId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!row) throw new Error("Scène introuvable.");
    // biome-ignore lint/suspicious/noExplicitAny: untyped row
    const scene = row as any;

    // 1. Find a sibling to redirect the user to AFTER the delete. Try the
    //    next scene first (same chronological flow), then the previous one.
    let redirectTo: string | null = null;
    if (scene.episode_id) {
      const { data: siblings } = await supabase
        .from("scenes")
        // biome-ignore lint/suspicious/noExplicitAny: cols pending sync
        .select("id, order_index" as any)
        // biome-ignore lint/suspicious/noExplicitAny: episode_id pending sync
        .eq("episode_id" as any, scene.episode_id)
        .neq("id", parsedInput.sceneId)
        .order("order_index" as any, { ascending: true });
      // biome-ignore lint/suspicious/noExplicitAny: untyped rows
      const list = (siblings ?? []) as any[];
      const myOrder = (scene.order_index as number) ?? 0;
      const next = list.find((s) => (s.order_index as number) > myOrder);
      const prev = [...list]
        .reverse()
        .find((s) => (s.order_index as number) < myOrder);
      redirectTo =
        (next?.id as string | undefined) ??
        (prev?.id as string | undefined) ??
        null;
    }

    // 2. Delete the row.
    {
      const { error: delErr } = await supabase
        .from("scenes")
        .delete()
        .eq("id", parsedInput.sceneId);
      if (delErr) throw new Error(`delete scene: ${delErr.message}`);
    }

    // 3. Compact downstream order_index (-1) so there's no gap left and
    //    future inserts at the tail keep the right index. Walk ascending
    //    to avoid duplicates if a unique index gets added later.
    if (scene.episode_id) {
      const sourceOrder = (scene.order_index as number) ?? 0;
      const { data: downstream } = await supabase
        .from("scenes")
        // biome-ignore lint/suspicious/noExplicitAny: cols pending sync
        .select("id, order_index" as any)
        // biome-ignore lint/suspicious/noExplicitAny: episode_id pending sync
        .eq("episode_id" as any, scene.episode_id)
        .gt("order_index" as any, sourceOrder)
        .order("order_index" as any, { ascending: true });
      // biome-ignore lint/suspicious/noExplicitAny: untyped rows
      for (const s of (downstream ?? []) as any[]) {
        await supabase
          .from("scenes")
          // biome-ignore lint/suspicious/noExplicitAny: cols
          .update({ order_index: (s.order_index as number) - 1 } as any)
          .eq("id", s.id);
      }
    }

    revalidatePath(`/projects/${scene.series_id}`);
    return { deletedSceneId: parsedInput.sceneId, redirectTo };
  });

export const insertSceneAfterAction = authActionClient
  .schema(
    z.object({
      /** The scene that the new one should appear AFTER. */
      afterSceneId: z.string().uuid(),
    })
  )
  .action(async ({ parsedInput, ctx }) => {
    const supabase = await createSupabaseClient();

    const { data: row, error } = await supabase
      .from("scenes")
      // biome-ignore lint/suspicious/noExplicitAny: cols pending gen-types
      .select("id, series_id, episode_id, location_id, order_index" as any)
      .eq("id", parsedInput.afterSceneId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!row) throw new Error("Scène introuvable.");
    // biome-ignore lint/suspicious/noExplicitAny: untyped row
    const scene = row as any;
    if (!scene.episode_id) {
      throw new Error("Cette scène n'a pas d'épisode parent.");
    }

    const sourceOrder = (scene.order_index as number) ?? 0;

    // 1. Shift every downstream scene by +1 to free the slot at
    //    sourceOrder + 1. Walk from the highest order down so we never
    //    write a duplicate even if a unique index gets added later.
    const { data: downstream } = await supabase
      .from("scenes")
      // biome-ignore lint/suspicious/noExplicitAny: cols pending sync
      .select("id, order_index" as any)
      // biome-ignore lint/suspicious/noExplicitAny: episode_id pending sync
      .eq("episode_id" as any, scene.episode_id)
      .gt("order_index" as any, sourceOrder)
      .order("order_index" as any, { ascending: false });
    // biome-ignore lint/suspicious/noExplicitAny: untyped rows
    for (const s of (downstream ?? []) as any[]) {
      await supabase
        .from("scenes")
        // biome-ignore lint/suspicious/noExplicitAny: cols
        .update({ order_index: s.order_index + 1 } as any)
        .eq("id", s.id);
    }

    // 2. Insert the empty scene at sourceOrder + 1.
    const { data: inserted, error: insertErr } = await supabase
      .from("scenes")
      .insert({
        title: "Nouvelle scène",
        action: "",
        dialogue: "",
        script: "",
        series_id: scene.series_id,
        owner_id: ctx.userId,
        location_id: scene.location_id,
        // biome-ignore lint/suspicious/noExplicitAny: episode_id col
        episode_id: scene.episode_id,
        order_index: sourceOrder + 1,
      } as any)
      .select("id")
      .single();
    if (insertErr) throw new Error(`insert scene: ${insertErr.message}`);

    revalidatePath(`/projects/${scene.series_id}`);
    revalidatePath(
      `/projects/${scene.series_id}/scenes/${parsedInput.afterSceneId}`
    );
    return { sceneId: (inserted as { id: string }).id };
  });

export const appendSceneToEpisodeAction = authActionClient
  .schema(
    z.object({
      episodeId: z.string().uuid(),
    }),
  )
  .action(async ({ parsedInput, ctx }) => {
    const supabase = await createSupabaseClient();

    const { data: ep, error: epErr } = await supabase
      .from("episodes")
      // biome-ignore lint/suspicious/noExplicitAny: cols pending gen-types
      .select("id, series_id" as any)
      .eq("id", parsedInput.episodeId)
      .maybeSingle();
    if (epErr) throw new Error(epErr.message);
    if (!ep) throw new Error("Épisode introuvable.");
    // biome-ignore lint/suspicious/noExplicitAny: untyped row
    const episode = ep as any;

    const { data: lastScene } = await supabase
      .from("scenes")
      // biome-ignore lint/suspicious/noExplicitAny: cols pending gen-types
      .select("order_index, location_id" as any)
      // biome-ignore lint/suspicious/noExplicitAny: episode_id col
      .eq("episode_id" as any, parsedInput.episodeId)
      .order("order_index" as any, { ascending: false })
      .limit(1)
      .maybeSingle();
    // biome-ignore lint/suspicious/noExplicitAny: untyped row
    const last = lastScene as any;
    const nextOrder = last ? (last.order_index as number) + 1 : 0;

    const { data: inserted, error: insertErr } = await supabase
      .from("scenes")
      .insert({
        title: "Nouvelle scène",
        action: "",
        dialogue: "",
        script: "",
        series_id: episode.series_id,
        owner_id: ctx.userId,
        location_id: last?.location_id ?? null,
        // biome-ignore lint/suspicious/noExplicitAny: episode_id col
        episode_id: parsedInput.episodeId,
        order_index: nextOrder,
      } as any)
      .select("id")
      .single();
    if (insertErr) throw new Error(`insert scene: ${insertErr.message}`);

    revalidatePath(`/projects/${episode.series_id}`);
    return { sceneId: (inserted as { id: string }).id };
  });

export const splitSceneAction = authActionClient
  .schema(
    z.object({
      sceneId: z.string().uuid(),
      /** Default: 70 syllables (~15s). UI may pass less for tighter cuts. */
      syllableBudget: z.number().int().min(10).max(200).optional(),
    })
  )
  .action(async ({ parsedInput, ctx }) => {
    const { findSplitPoint, SYLLABLE_BUDGET } = await import(
      "@/app/(app-pages)/projects/_domain/dialogue-split"
    );
    const supabase = await createSupabaseClient();

    const { data: row, error } = await supabase
      .from("scenes")
      // biome-ignore lint/suspicious/noExplicitAny: cols
      .select(
        "id, title, action, dialogue, series_id, episode_id, location_id, order_index" as any
      )
      .eq("id", parsedInput.sceneId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!row) throw new Error("Scène introuvable.");
    // biome-ignore lint/suspicious/noExplicitAny: untyped row
    const scene = row as any;

    const split = findSplitPoint(
      scene.dialogue ?? "",
      parsedInput.syllableBudget ?? SYLLABLE_BUDGET[15]
    );
    if (!split) {
      throw new Error(
        "Le dialogue tient déjà dans une scène — pas besoin de découper."
      );
    }

    // 1. Trim the source scene's dialogue to the first segment.
    const trimmedDialogue = split.firstLines.join("\n");
    {
      const { error: updateErr } = await supabase
        .from("scenes")
        // biome-ignore lint/suspicious/noExplicitAny: cols
        .update({ dialogue: trimmedDialogue } as any)
        .eq("id", parsedInput.sceneId);
      if (updateErr)
        throw new Error(`update source scene: ${updateErr.message}`);
    }

    // 2. Insert the continuation scene in the same episode. To preserve
    //    chronology, we shift every scene whose order_index is greater than
    //    the source's by +1, then insert the new scene at source.order + 1.
    const sourceOrder = (scene.order_index as number) ?? 0;
    if (sourceOrder > 0) {
      // Increment downstream scenes (highest first to avoid unique-index
      // collisions if we ever add one). Plain UPDATE in a single statement.
      const { data: downstream } = await supabase
        .from("scenes")
        // biome-ignore lint/suspicious/noExplicitAny: cols pending sync
        .select("id, order_index" as any)
        // biome-ignore lint/suspicious/noExplicitAny: episode_id pending sync
        .eq("episode_id" as any, scene.episode_id)
        .gt("order_index" as any, sourceOrder)
        .order("order_index" as any, { ascending: false });
      // biome-ignore lint/suspicious/noExplicitAny: untyped rows
      for (const s of (downstream ?? []) as any[]) {
        await supabase
          .from("scenes")
          // biome-ignore lint/suspicious/noExplicitAny: cols
          .update({ order_index: s.order_index + 1 } as any)
          .eq("id", s.id);
      }
    }

    const continuationTitle =
      typeof scene.title === "string" && scene.title.trim().length > 0
        ? `${scene.title.trim()} — suite`
        : "Suite de scène";
    const { data: inserted, error: insertErr } = await supabase
      .from("scenes")
      .insert({
        title: continuationTitle,
        action: "",
        dialogue: split.rest.join("\n"),
        script: "",
        series_id: scene.series_id,
        owner_id: ctx.userId,
        location_id: scene.location_id,
        // biome-ignore lint/suspicious/noExplicitAny: episode_id col
        episode_id: scene.episode_id,
        order_index: sourceOrder + 1,
      } as any)
      .select("id")
      .single();
    if (insertErr) throw new Error(`insert continuation: ${insertErr.message}`);

    revalidatePath(
      `/projects/${scene.series_id}/scenes/${parsedInput.sceneId}`
    );
    revalidatePath(`/projects/${scene.series_id}`);
    return {
      sourceSceneId: parsedInput.sceneId,
      continuationSceneId: inserted.id,
      firstSyllables: split.firstSyllables,
      restSyllables: split.restSyllables,
    };
  });

// ---------------------------------------------------------------------------
// Generate scene keyframe — Nano Banana Pro composes a still per scene from
// the Omni-compiled prompt + project reference photos. The user picks which
// variant becomes the canonical keyframe (later fed to Kling for video).
// ---------------------------------------------------------------------------

// Instantiated PER CALL with userId/sceneId/frame so the logger can scope
// every entry — a shared singleton would lose the audit context.
const defaultSceneImageGenerator: SceneImageGenerator =
  new NanoBananaSceneImageGenerator();
const openaiSceneGenerator = new OpenAISceneImageGenerator();

export const generateSceneImagesAction = authActionClient
  .schema(
    z.object({
      sceneId: z.string().uuid(),
      /** Which keyframe we're generating: opening or closing still. */
      frame: z.enum(["start", "end"]).default("start"),
      count: z.number().int().min(1).max(4).default(2),
      /** Optional iteration hint. When provided we persist it on the scene
       *  (in the per-frame hint column) and feed it to the generator. */
      hint: z.string().optional(),
    })
  )
  .action(async ({ parsedInput, ctx }) => {
    const supabase = await createSupabaseClient();
    const cols = FRAME_COLS[parsedInput.frame];

    // 1. Load scene + project context for the compiler. We pull action_plan
    //    and dialogue too so the FIN frame can be enriched with the
    //    expected camera-end + last-line emotional cue.
    const { data: row, error } = await supabase
      .from("scenes")
      // biome-ignore lint/suspicious/noExplicitAny: per-frame hint cols
      .select(
        `id, title, action, dialogue, action_plan, ${cols.hint}, start_image_url, series_id, episode_id, order_index,
         series:series(style),
         episode:episodes(id, title)` as any
      )
      .eq("id", parsedInput.sceneId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!row) throw new Error("Scène introuvable.");
    // biome-ignore lint/suspicious/noExplicitAny: untyped row
    const scene = row as any;
    const projectId: string = scene.series_id;
    const styleId: string = scene.series?.style ?? "natural";

    // 2. Load characters + locations with their reference photos.
    const [charsRes, locsRes] = await Promise.all([
      supabase
        .from("characters")
        // biome-ignore lint/suspicious/noExplicitAny: image_url
        .select("id, name, description, image_url" as any)
        .eq("series_id", projectId),
      supabase
        .from("locations")
        // biome-ignore lint/suspicious/noExplicitAny: image_url
        .select("id, name, description, image_url" as any)
        .eq("series_id", projectId),
    ]);
    if (charsRes.error) throw new Error(charsRes.error.message);
    if (locsRes.error) throw new Error(locsRes.error.message);

    // biome-ignore lint/suspicious/noExplicitAny: untyped rows
    const characters = ((charsRes.data ?? []) as any[]).map((c) => ({
      id: c.id,
      name: c.name,
      description: c.description ?? "",
      imageUrl: c.image_url ?? null,
    }));

    // 3. Resolve episode-level context (scene N/total + previous beat) so
    //    the compiler can pin a tight "Episode context" block at the top of
    //    the prompt — anchors identity / setting on long episodes.
    let sceneContext:
      | {
          episodeTitle?: string;
          sceneIndex?: number;
          sceneTotal?: number;
          previousBeat?: string;
        }
      | undefined;
    if (scene.episode_id) {
      const { data: siblingScenes } = await supabase
        .from("scenes")
        // biome-ignore lint/suspicious/noExplicitAny: cols pending sync
        .select("id, action, order_index" as any)
        .eq("episode_id", scene.episode_id)
        .order("order_index" as any, { ascending: true });
      // biome-ignore lint/suspicious/noExplicitAny: untyped rows
      const sibs = (siblingScenes ?? []) as any[];
      const myIdx = sibs.findIndex((s) => s.id === scene.id);
      const prev = myIdx > 0 ? sibs[myIdx - 1] : null;
      sceneContext = {
        episodeTitle: scene.episode?.title ?? undefined,
        sceneIndex: myIdx >= 0 ? myIdx + 1 : undefined,
        sceneTotal: sibs.length || undefined,
        previousBeat: prev?.action ? String(prev.action) : undefined,
      };
    }

    // 4. Compile the scene into the neutral IR. The compiler resolves
    //    @mentions to {{ref:<id>}} tokens with Unicode word boundaries —
    //    same treatment for characters AND locations. Renderers anchor
    //    references by stable id so the references→prompt alignment can't
    //    drift the way it did in commit 92ca1e9.
    const compilerCharacters: CompilerCharacter[] = characters.map((c) => ({
      id: c.id,
      name: c.name,
      description: c.description,
      imageUrl: c.imageUrl,
    }));
    // biome-ignore lint/suspicious/noExplicitAny: untyped rows
    const compilerLocations: CompilerLocation[] = ((locsRes.data ?? []) as any[]).map(
      (l) => ({
        id: l.id,
        name: l.name,
        description: l.description ?? "",
        imageUrl: l.image_url ?? null,
      }),
    );
    const compiledScene = compileScene({
      action: scene.action ?? "",
      actionPlan: scene.action_plan ?? "",
      dialogue: scene.dialogue ?? "",
      characters: compilerCharacters,
      locations: compilerLocations,
      style: stylePresetById(styleId) ?? null,
      context: sceneContext,
    });

    if (!compiledScene.action.trim() && !compiledScene.actionPlan.trim()) {
      throw new Error(
        "La scène est vide — écris au moins l'action avant de générer."
      );
    }

<<<<<<< HEAD
=======
    // 4. Build the reference list. Only characters/locations actually
    //    mentioned in the scene get their photos attached, in order of
    //    first appearance, to keep the multimodal payload focused.
    //    Includes action_plan so a character introduced only in the
    //    camera plan still gets its photo through to the generator.
    const haystack = `${scene.action ?? ""}\n${scene.action_plan ?? ""}\n${
      scene.dialogue ?? ""
    }`.toLowerCase();
    const usedRefs: SceneKeyframeReference[] = [];

    // biome-ignore lint/suspicious/noExplicitAny: untyped rows
    const locations = ((locsRes.data ?? []) as any[]).filter(
      (l) => l.image_url && haystack.includes(l.name.toLowerCase())
    );
    for (const l of locations) {
      usedRefs.push({
        label: l.name,
        description: l.description ?? "",
        imageUrl: l.image_url,
        kind: "location",
      });
    }

    const charsByOrder = [...characters]
      .filter((c) => c.imageUrl && haystack.includes(c.name.toLowerCase()))
      .sort((a, b) => {
        const ia = haystack.indexOf(a.name.toLowerCase());
        const ib = haystack.indexOf(b.name.toLowerCase());
        return ia - ib;
      });
    for (const c of charsByOrder) {
      if (!c.imageUrl) continue;
      usedRefs.push({
        label: c.name,
        description: c.description,
        imageUrl: c.imageUrl,
        kind: "character",
      });
    }

>>>>>>> 7db9430 (Améliore le pipeline de génération de scènes : export scene)
    // 4b. Continuity anchor: when generating the END frame and a start
    //     frame has already been validated, attach it as a 'continuity' ref
    //     so Nano Banana renders a LATER moment of the same shot instead of
    //     inventing a disconnected closing image (test report §1).
    const startImageForContinuity: string | null =
<<<<<<< HEAD
      parsedInput.frame === "end" ? (scene.start_image_url ?? null) : null;
=======
      parsedInput.frame === "end" ? scene.start_image_url ?? null : null;
    if (startImageForContinuity) {
      // Push at the FRONT so the continuity image is "Image 1" in the
      // legend — the model gives the first reference the most weight, and
      // we want the spatial anchor to dominate over identity refs.
      usedRefs.unshift({
        label: "Image de départ — continuité spatiale",
        description:
          "Frame validée du début de ce même plan. Mêmes personnages / décor / lumière / cadrage.",
        imageUrl: startImageForContinuity,
        kind: "continuity",
      });
    }

    // 4c. Hard cap on the number of reference images. Beyond ~4 refs Nano
    //     Banana Pro starts losing identity / setting consistency (test
    //     report §4 — "perte de contexte à partir de la scène 5"). We
    //     prioritize: continuity > characters by order of appearance >
    //     locations. Anything beyond MAX_REFS gets dropped, with a warning
    //     in the logs so we can tune.
    //     Priority: continuity > locations > characters by order of appearance.
    const MAX_REFS = 4;
    if (usedRefs.length > MAX_REFS) {
      const dropped = usedRefs
        .slice(MAX_REFS)
        .map((r) => `${r.kind}:${r.label}`)
        .join(", ");
      console.warn(
        `[SceneImage] reference cap reached — keeping first ${MAX_REFS}, dropping: ${dropped}`
      );
    }
    const cappedRefs = usedRefs.slice(0, MAX_REFS);

    // Lightweight payload audit so we can spot oversize / malformed inputs
    // when the SDK throws "fetch failed".
    console.log("[SceneImage] generating", {
      sceneId: parsedInput.sceneId,
      count: parsedInput.count,
      promptChars: omni.prompt.length,
      refs: cappedRefs.map((r) => ({
        kind: r.kind,
        label: r.label,
        urlPrefix: r.imageUrl.slice(0, 30),
        urlLength: r.imageUrl.length,
      })),
    });
>>>>>>> 7db9430 (Améliore le pipeline de génération de scènes : export scene)

    // 5. Mark frame as generating BEFORE the call so the UI can poll/show.
    await updateSceneImage(supabase, parsedInput.sceneId, {
      [cols.status]: "generating",
      [cols.error]: null,
    });

    // 6. Fan out N parallel calls. Resolve the hint: prefer what the user
    //    just typed (parsedInput.hint), else the persisted per-frame hint.
    const effectiveHint =
      typeof parsedInput.hint === "string"
        ? parsedInput.hint
        : scene[cols.hint] ?? "";

    // Frame-orientation suffix: nudge Nano Banana toward the right instant.
    // Build the frame-orientation cue. For the END frame we enrich with
    // the camera plan ending + the last spoken line, so Nano Banana
    // captures the EXACT moment the scene closes on (not a generic
    // "conclusion"). For the START frame, we focus on opening posture.
    let frameHint: string;
    if (parsedInput.frame === "start") {
      frameHint =
        "Cadre cet instant comme le tout DÉBUT de la scène : posture initiale, regards qui s'amorcent, geste qui commence.";
    } else {
      const parts: string[] = [
        "Cadre cet instant comme la toute FIN de la scène : posture finale, geste accompli, expression conclusive — ce que la caméra cadre à la dernière seconde avant la coupe.",
      ];
      const planTail = String(scene.action_plan ?? "").trim();
      if (planTail) {
        // The plan often ends with a "puis remonter sur @X" — that tail
        // is the closing shot. We pass the WHOLE plan since Nano Banana
        // can pick the relevant ending portion itself.
        parts.push(`Plan caméra de la scène : ${planTail}`);
      }
      const lastDialogue = parseLastDialogueLine(String(scene.dialogue ?? ""));
      if (lastDialogue.speaker && lastDialogue.line) {
        parts.push(
          `Dernière réplique prononcée juste avant ce moment : ${lastDialogue.speaker} — « ${lastDialogue.line} ». Cadre l\'expression / la posture qui découle de cette réplique (réaction, après-coup).`
        );
      } else if (lastDialogue.line) {
        parts.push(
          `Dernière réplique : « ${lastDialogue.line} ». Cadre la posture qui en découle.`
        );
      }
      frameHint = parts.join("\n");
    }
    const hintWithFrame = effectiveHint
      ? `${frameHint}\n${effectiveHint}`
      : frameHint;

    // Translate the IR text fields + the frame hint into English. Nano
    // Banana Pro produces noticeably tighter compositions on English
    // cinematic prompts. The translator preserves {{ref:UUID}} tokens (and
    // shot codes) verbatim — see translate-to-english.ts.
    const [actionEn, planEn, hintEn] = await Promise.all([
      translateToEnglish(ctx.userId, compiledScene.action),
      translateToEnglish(ctx.userId, compiledScene.actionPlan),
      translateToEnglish(ctx.userId, hintWithFrame),
    ]);
    const translatedScene = {
      ...compiledScene,
      action: actionEn,
      actionPlan: planEn,
    };

    // 4c. Render the final prompt for Nano Banana. The renderer owns the
    //     reference ordering (continuity first, then catalog in scene
    //     order) and anchors every reference in the prose by stable refId
    //     — no more drift between legend and scene text.
    const rendered = renderForNanoBanana(translatedScene, {
      aspectRatio: "9:16",
      hint: hintEn,
      continuity: startImageForContinuity
        ? { imageUrl: startImageForContinuity }
        : undefined,
    });

    // 4d. Hard cap on the number of reference images. Beyond ~4 refs Nano
    //     Banana Pro starts losing identity / setting consistency (test
    //     report §4 — "perte de contexte à partir de la scène 5"). The
    //     renderer puts continuity first, then catalog in scene order, so
    //     a simple head-slice preserves the right priority.
    const MAX_REFS = 4;
    if (rendered.references.length > MAX_REFS) {
      const dropped = rendered.references
        .slice(MAX_REFS)
        .map((r) => `${r.kind}:${r.label}`)
        .join(", ");
      console.warn(
        `[SceneImage] reference cap reached — keeping first ${MAX_REFS}, dropping: ${dropped}`,
      );
    }
    const cappedRefs = rendered.references
      .slice(0, MAX_REFS)
      .map((r) => ({
        label: r.label,
        description: r.description,
        imageUrl: r.imageUrl,
        kind: r.kind,
      } satisfies SceneKeyframeReference));

    console.log("\n=== [generateSceneImagesAction] PROMPT (EN) ===");
    console.log(rendered.prompt);
    console.log("\n=== [generateSceneImagesAction] REFERENCES ===");
    console.log(
      cappedRefs.map((r) => `${r.kind}: ${r.label}`).join("\n") ||
        "(no references)",
    );
    console.log("=== [generateSceneImagesAction] END ===\n");
    for (const w of compiledScene.warnings) {
      console.warn(`[SceneImage] compiler warning: ${w}`);
    }

    const sceneImageGenerator = new NanoBananaSceneImageGenerator({
      userId: ctx.userId,
      sceneId: parsedInput.sceneId,
      seriesId: scene.series_id ?? null,
      frame: parsedInput.frame,
    });

    // Pre-flight credit hold for the batch. Nano Banana Pro charges
    // per image — hold count × per-image cost up-front. On success
    // we commit; on failure we refund 100%. Mirrors the video flow.
    const imageModel = "gemini-3-pro-image-preview";
    const perImageUsd = estimateImageCost(imageModel) ?? 0;
    const batchUsd = Number((perImageUsd * parsedInput.count).toFixed(6));
    let imageHoldTxId: string | undefined;
    try {
      const hold = await holdCredits({
        user_id: ctx.userId,
        operation: "image_gen",
        provider_cost_usd: batchUsd,
        provider: imageModel,
        model: imageModel,
        ref_kind: "scene",
        ref_id: parsedInput.sceneId,
        description: `Generate scene image (${parsedInput.count}× ${imageModel})`,
        metadata: {
          frame: parsedInput.frame,
          count: parsedInput.count,
        },
      });
      imageHoldTxId = hold.tx_id;
    } catch (err) {
      if (err instanceof InsufficientCreditsError) {
        await updateSceneImage(supabase, parsedInput.sceneId, {
          [cols.status]: "error",
          [cols.error]: err.message,
        });
        throw new Error(err.message);
      }
      throw err;
    }

    let outputs;
    try {
      outputs = await Promise.all(
        Array.from({ length: parsedInput.count }, (_, variantIndex) =>
          defaultSceneImageGenerator.generate({
            // rendered.prompt is the final prompt — system instructions,
            // legend, continuity block, scene description, hint and style
            // guide are already inlined by renderForNanoBanana.
            prompt: rendered.prompt,
            references: cappedRefs,
            aspectRatio: "9:16",
<<<<<<< HEAD
          }),
        ),
=======
            hint: hintEn,
            auditContext: {
              sceneId: parsedInput.sceneId,
              operation: "phase1-generate",
              frame: parsedInput.frame,
              variantIndex,
              omniPromptFr: omni.prompt,
              omniPromptEn,
              hintFr: hintWithFrame,
              hintEn,
            },
          })
        )
>>>>>>> 7db9430 (Améliore le pipeline de génération de scènes : export scene)
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Erreur inconnue";
      await updateSceneImage(supabase, parsedInput.sceneId, {
        [cols.status]: "error",
        [cols.error]: msg,
      });
      if (imageHoldTxId) {
        await refundHold({
          user_id: ctx.userId,
          hold_tx_id: imageHoldTxId,
          reason: `Refund: scene image gen failed (${msg.slice(0, 200)})`,
          metadata: { scene_id: parsedInput.sceneId, model: imageModel },
        }).catch((e) => console.error("[refund-hold] image", e));
      }
      // Track the failed batch in llm_usage too — operational
      // observability shouldn't only capture successes.
      await recordUsage({
        user_id: ctx.userId,
        series_id: scene.series_id ?? null,
        scene_id: parsedInput.sceneId,
        provider: imageModel,
        model: imageModel,
        operation: "image_gen",
        status: "error",
        error_message: msg,
        metadata: {
          frame: parsedInput.frame,
          count: parsedInput.count,
        },
      });
      throw new Error(msg);
    }

    // Provider call succeeded — record one llm_usage row per image
    // generated. Nano Banana Pro charges flat per image; we credit the
    // batch via commitHold (wallet) AND insert a usage row (operational
    // dashboard / per-model stats).
    await recordUsage({
      user_id: ctx.userId,
      series_id: scene.series_id ?? null,
      scene_id: parsedInput.sceneId,
      provider: imageModel,
      model: imageModel,
      operation: "image_gen",
      cost_usd: batchUsd,
      status: "success",
      metadata: {
        frame: parsedInput.frame,
        count: parsedInput.count,
      },
    });

    if (imageHoldTxId) {
      await commitHold({
        user_id: ctx.userId,
        hold_tx_id: imageHoldTxId,
        actual_usd_cost: batchUsd,
        operation: "image_gen",
        description: `Settle hold for scene image gen ${parsedInput.sceneId}`,
        metadata: {
          scene_id: parsedInput.sceneId,
          model: imageModel,
          count: parsedInput.count,
        },
      }).catch((e) => console.error("[commit-hold] image", e));
    }

    // 7. Persist variants — append to keep older drafts available.
    const { data: existingRow } = await supabase
      .from("scenes")
      // biome-ignore lint/suspicious/noExplicitAny: per-frame variants col
      .select(cols.variants as any)
      .eq("id", parsedInput.sceneId)
      .maybeSingle();
    // biome-ignore lint/suspicious/noExplicitAny: untyped row
    const prior: any[] = Array.isArray((existingRow as any)?.[cols.variants])
      ? (existingRow as any)[cols.variants]
      : [];
    const now = Date.now();
    const newVariants = outputs.map((o, i) => ({
      url: o.imageUrl,
      createdAt: now + i,
    }));
    const merged = [...newVariants, ...prior].slice(0, 12);

    // biome-ignore lint/suspicious/noExplicitAny: dynamic column patch
    const finalPatch: any = {
      [cols.status]: "ready",
      [cols.variants]: merged,
      [cols.error]: null,
    };
    if (parsedInput.hint !== undefined) {
      finalPatch[cols.hint] = parsedInput.hint;
    }
    await updateSceneImage(supabase, parsedInput.sceneId, finalPatch);

    revalidatePath(`/projects/${projectId}/scenes/${parsedInput.sceneId}`);
    return { frame: parsedInput.frame, variants: newVariants };
  });

// ---------------------------------------------------------------------------
// Vision-based prompt improvement — read the blocking off the existing
// reference image and rewrite the user's free-text prompt into a
// position-aware version. Helps Nano Banana keep the cast in the right
// place from one frame to the next.
// ---------------------------------------------------------------------------

// Per-call instantiation (with the user's LiteLLM key) replaces a
// shared singleton — see enhanceImagePromptAction below.

export const enhanceImagePromptAction = authActionClient
  .schema(
    z.object({
      sceneId: z.string().uuid(),
      frame: z.enum(["start", "end"]),
      /** What the user typed so far. May be empty — the enhancer drafts
       *  from scratch when nothing is there yet. */
      userPrompt: z.string().max(4_000).default(""),
    })
  )
  .action(async ({ parsedInput, ctx }) => {
    const supabase = await createSupabaseClient();

    const { data: row, error } = await supabase
      .from("scenes")
      // biome-ignore lint/suspicious/noExplicitAny: per-frame cols
      .select("id, series_id, start_image_url, end_image_url" as any)
      .eq("id", parsedInput.sceneId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!row) throw new Error("Scène introuvable.");
    // biome-ignore lint/suspicious/noExplicitAny: untyped row
    const scene = row as any;

    // Visual anchor: for the END frame, the START image IS the continuity
    // anchor (same convention as the keyframe generator). For the START
    // frame, the user is iterating on what they already have — use the
    // selected start variant as anchor. Falls back to the end image if
    // somehow only that exists.
    const anchor =
      parsedInput.frame === "end"
        ? scene.start_image_url ?? scene.end_image_url ?? null
        : scene.start_image_url ?? scene.end_image_url ?? null;
    if (!anchor) {
      throw new Error(
        "Aucune image de référence — génère ou importe d'abord une image pour qu'on puisse l'analyser."
      );
    }

    const { data: chars, error: charsErr } = await supabase
      .from("characters")
      .select("name")
      .eq("series_id", scene.series_id);
    if (charsErr) throw new Error(charsErr.message);
    const knownCharacterNames = (chars ?? [])
      .map((c) => (c as { name: string | null }).name)
      .filter((n): n is string => Boolean(n));

    // Mint/fetch the user's LiteLLM virtual key — gateway-only path, no
    // SDK fallback. Failure here is fatal (the gateway is the meter).
    const { ensureLiteLlmKey } = await import("@/lib/credits/litellm-keys");
    const { litellm_key } = await ensureLiteLlmKey(ctx.userId);
    const promptEnhancer: PromptEnhancer = new GeminiPromptEnhancer({
      litellmKey: litellm_key,
      userId: ctx.userId,
    });
    const result = await promptEnhancer.enhance({
      imageUrl: anchor,
      userPrompt: parsedInput.userPrompt,
      frame: parsedInput.frame,
      knownCharacterNames,
    });

    return result;
  });

/**
 * Internal helper: generate Phase 1 keyframes for a single scene without the
 * action client wrapper, so bulk actions can call it directly.
 * Returns null when the scene can't generate (no action / dialogue, etc.).
 */
async function generateSceneImagesCore(
  supabase: Awaited<ReturnType<typeof createSupabaseClient>>,
  sceneId: string,
  count: number,
<<<<<<< HEAD
  frame: SceneFrame,
  userId?: string | null,
=======
  frame: SceneFrame
>>>>>>> 7db9430 (Améliore le pipeline de génération de scènes : export scene)
): Promise<{ sceneId: string; variants: SceneImageVariant[] } | null> {
  const cols = FRAME_COLS[frame];
  const { data: row, error } = await supabase
    .from("scenes")
    // biome-ignore lint/suspicious/noExplicitAny: per-frame hint col
    .select(
      `id, action, dialogue, action_plan, ${cols.hint}, series_id,
       series:series(style)` as any
    )
    .eq("id", sceneId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!row) return null;
  // biome-ignore lint/suspicious/noExplicitAny: untyped row
  const scene = row as any;
  const projectId: string = scene.series_id;
  const styleId: string = scene.series?.style ?? "natural";

  const [charsRes, locsRes] = await Promise.all([
    supabase
      .from("characters")
      // biome-ignore lint/suspicious/noExplicitAny: image_url
      .select("id, name, description, image_url" as any)
      .eq("series_id", projectId),
    supabase
      .from("locations")
      // biome-ignore lint/suspicious/noExplicitAny: image_url
      .select("id, name, description, image_url" as any)
      .eq("series_id", projectId),
  ]);
  if (charsRes.error) throw new Error(charsRes.error.message);
  if (locsRes.error) throw new Error(locsRes.error.message);

  // biome-ignore lint/suspicious/noExplicitAny: untyped rows
  const characters = ((charsRes.data ?? []) as any[]).map((c) => ({
    id: c.id,
    name: c.name,
    description: c.description ?? "",
    imageUrl: c.image_url ?? null,
    visualDescriptor: c.visual_descriptor ?? null,
  }));

  const omni = compileSceneToOmni({
    action: scene.action ?? "",
    actionPlan: scene.action_plan ?? "",
    dialogue: scene.dialogue ?? "",
    characters,
    style: stylePresetById(styleId) ?? null,
  });
  if (!omni.prompt) return null;

  // Include action_plan in the @-mention scan — characters introduced
  // only in the camera plan (e.g. "Plan large sur @Zachary") would
  // otherwise be filtered out and their reference photo wouldn't reach
  // the keyframe generator. Same fix as the animate flow uses.
  const haystack = `${scene.action ?? ""}\n${scene.action_plan ?? ""}\n${
    scene.dialogue ?? ""
  }`.toLowerCase();
  const usedRefs: SceneKeyframeReference[] = [];
  const charsByOrder = [...characters]
    .filter((c) => c.imageUrl && haystack.includes(c.name.toLowerCase()))
    .sort((a, b) => {
      const ia = haystack.indexOf(a.name.toLowerCase());
      const ib = haystack.indexOf(b.name.toLowerCase());
      return ia - ib;
    });
  for (const c of charsByOrder) {
    if (!c.imageUrl) continue;
    usedRefs.push({
      label: c.name,
      description: c.description,
      imageUrl: c.imageUrl,
      kind: "character",
    });
  }
  // biome-ignore lint/suspicious/noExplicitAny: untyped rows
  const locations = ((locsRes.data ?? []) as any[]).filter(
    (l) => l.image_url && haystack.includes(l.name.toLowerCase())
  );
  for (const l of locations) {
    usedRefs.push({
      label: l.name,
      description: l.description ?? "",
      imageUrl: l.image_url,
      kind: "location",
    });
  }

  await updateSceneImage(supabase, sceneId, {
    [cols.status]: "generating",
    [cols.error]: null,
  });

  const persistedHint =
    typeof scene[cols.hint] === "string" ? scene[cols.hint] : "";
  let frameHint: string;
  if (frame === "start") {
    frameHint =
      "Cadre cet instant comme le tout DÉBUT de la scène : posture initiale, regards qui s'amorcent, geste qui commence.";
  } else {
    const parts: string[] = [
      "Cadre cet instant comme la toute FIN de la scène : posture finale, geste accompli, expression conclusive — ce que la caméra cadre à la dernière seconde avant la coupe.",
    ];
    const planTail = String(scene.action_plan ?? "").trim();
    if (planTail) {
      parts.push(`Plan caméra de la scène : ${planTail}`);
    }
    const lastDialogue = parseLastDialogueLine(String(scene.dialogue ?? ""));
    if (lastDialogue.speaker && lastDialogue.line) {
      parts.push(
        `Dernière réplique prononcée juste avant ce moment : ${lastDialogue.speaker} — « ${lastDialogue.line} ». Cadre l\'expression / la posture qui découle de cette réplique.`
      );
    } else if (lastDialogue.line) {
      parts.push(
        `Dernière réplique : « ${lastDialogue.line} ». Cadre la posture qui en découle.`
      );
    }
    frameHint = parts.join("\n");
  }
  const hintWithFrame = persistedHint
    ? `${frameHint}\n${persistedHint}`
    : frameHint;

  // Translate to English for Nano Banana — same rationale as the
  // single-scene action above. Tags survive thanks to the translator's
  // strict preservation rule.
  if (!userId) {
    throw new Error(
      "userId requis pour la traduction (route gateway pour métrer les crédits).",
    );
  }
  const [omniPromptEn, hintEn] = await Promise.all([
    translateToEnglish(userId, omni.prompt),
    translateToEnglish(userId, hintWithFrame),
  ]);

  const sceneImageGenerator = new NanoBananaSceneImageGenerator({
    userId: userId ?? null,
    sceneId,
    seriesId: scene.series_id ?? null,
    frame,
  });
  let outputs;
  try {
    outputs = await Promise.all(
      Array.from({ length: count }, (_, variantIndex) =>
        defaultSceneImageGenerator.generate({
          prompt: omniPromptEn,
          references: usedRefs,
          aspectRatio: "9:16",
          hint: hintEn,
          auditContext: {
            sceneId,
            operation: "phase1-bulk",
            frame,
            variantIndex,
            omniPromptFr: omni.prompt,
            omniPromptEn,
            hintFr: hintWithFrame,
            hintEn,
          },
        })
      )
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Erreur inconnue";
    await updateSceneImage(supabase, sceneId, {
      [cols.status]: "error",
      [cols.error]: msg,
    });
    throw err;
  }

  const { data: existingRow } = await supabase
    .from("scenes")
    // biome-ignore lint/suspicious/noExplicitAny: per-frame variants col
    .select(cols.variants as any)
    .eq("id", sceneId)
    .maybeSingle();
  // biome-ignore lint/suspicious/noExplicitAny: untyped row
  const prior: any[] = Array.isArray((existingRow as any)?.[cols.variants])
    ? (existingRow as any)[cols.variants]
    : [];
  const now = Date.now();
  const newVariants = outputs.map((o, i) => ({
    url: o.imageUrl,
    createdAt: now + i,
  }));
  const merged = [...newVariants, ...prior].slice(0, 12);

  await updateSceneImage(supabase, sceneId, {
    [cols.status]: "ready",
    [cols.variants]: merged,
    [cols.error]: null,
  });

  return { sceneId, variants: newVariants };
}

/**
 * Bulk Phase 1: generate keyframes for every scene in an episode that has
 * action+dialogue but no validated keyframe yet. Limited concurrency (2)
 * to stay below Gemini's rate limits without dragging the wall clock.
 */
export const generateEpisodeImagesAction = authActionClient
  .schema(
    z.object({
      episodeId: z.string().uuid(),
      count: z.number().int().min(1).max(4).default(2),
      /** When false, scenes that already have a selected keyframe are skipped. */
      includeAlreadyValidated: z.boolean().default(false),
    })
  )
  .action(async ({ parsedInput, ctx }) => {
    const supabase = await createSupabaseClient();

    const { data: episodeRow, error: epErr } = await supabase
      .from("episodes")
      .select("series_id")
      .eq("id", parsedInput.episodeId)
      .maybeSingle();
    if (epErr) throw new Error(epErr.message);
    if (!episodeRow) throw new Error("Épisode introuvable.");
    const projectId = episodeRow.series_id as string;

    const { data: sceneRows, error: scenesErr } = await supabase
      .from("scenes")
      // biome-ignore lint/suspicious/noExplicitAny: cols pending sync
      .select(
        "id, action, dialogue, start_image_url, end_image_url, created_at" as any
      )
      .eq("episode_id", parsedInput.episodeId)
      .order("created_at", { ascending: true });
    if (scenesErr) throw new Error(scenesErr.message);

    // biome-ignore lint/suspicious/noExplicitAny: untyped rows
    const scenes = ((sceneRows ?? []) as any[]).filter((s) => {
      if (!String(s.action ?? "").trim() && !String(s.dialogue ?? "").trim()) {
        return false; // empty scene — nothing to generate
      }
      // Bulk pass generates BOTH frames per scene. If both are already
      // selected, skip — unless the user opts in.
      if (
        !parsedInput.includeAlreadyValidated &&
        s.start_image_url &&
        s.end_image_url
      ) {
        return false;
      }
      return true;
    });

    const generated: string[] = [];
    const errors: Array<{ sceneId: string; message: string }> = [];

    // Concurrency = 2: enough to amortize, low enough to avoid quota errors.
    const queue = [...scenes];
    const workers = Array.from(
      { length: Math.min(2, queue.length) },
      async () => {
        while (queue.length > 0) {
          const next = queue.shift();
          if (!next) break;
          try {
            // Generate the missing frame(s). If a frame is already validated
            // and the user didn't ask for re-gen, leave it alone.
            const needStart =
              parsedInput.includeAlreadyValidated || !next.start_image_url;
            const needEnd =
              parsedInput.includeAlreadyValidated || !next.end_image_url;
            if (needStart) {
              await generateSceneImagesCore(
                supabase,
                next.id,
                parsedInput.count,
<<<<<<< HEAD
                "start",
                ctx.userId,
=======
                "start"
>>>>>>> 7db9430 (Améliore le pipeline de génération de scènes : export scene)
              );
            }
            if (needEnd) {
              await generateSceneImagesCore(
                supabase,
                next.id,
                parsedInput.count,
<<<<<<< HEAD
                "end",
                ctx.userId,
=======
                "end"
>>>>>>> 7db9430 (Améliore le pipeline de génération de scènes : export scene)
              );
            }
            generated.push(next.id);
          } catch (err) {
            errors.push({
              sceneId: next.id,
              message: err instanceof Error ? err.message : "Erreur inconnue",
            });
          }
        }
      }
    );
    await Promise.all(workers);

    revalidatePath(`/projects/${projectId}`);
    return {
      generated: generated.length,
      skipped: (sceneRows?.length ?? 0) - scenes.length,
      errors,
    };
  });

/**
 * Bypass Phase 1 entirely: the user uploads their own image and we set it
 * as the validated keyframe straight away. The image is also pushed onto
 * image_variants[] so it stays selectable later (and re-generations don't
 * lose it). Status flips to 'ready' so the rest of the pipeline (Phase 2)
 * unlocks immediately.
 */
export const importSceneImageAction = authActionClient
  .schema(
    z.object({
      sceneId: z.string().uuid(),
      projectId: z.string().uuid(),
      frame: z.enum(["start", "end"]).default("start"),
      /** Data URL or remote URL. Caller resizes via resize-image.ts. */
      imageUrl: z.string().min(1),
    })
  )
  .action(async ({ parsedInput }) => {
    const supabase = await createSupabaseClient();
    const cols = FRAME_COLS[parsedInput.frame];
    const { data: existingRow } = await supabase
      .from("scenes")
      // biome-ignore lint/suspicious/noExplicitAny: per-frame variants col
      .select(cols.variants as any)
      .eq("id", parsedInput.sceneId)
      .maybeSingle();
    // biome-ignore lint/suspicious/noExplicitAny: untyped row
    const prior: any[] = Array.isArray((existingRow as any)?.[cols.variants])
      ? (existingRow as any)[cols.variants]
      : [];
    const merged = [
      { url: parsedInput.imageUrl, createdAt: Date.now() },
      ...prior.filter((v) => v?.url !== parsedInput.imageUrl),
    ].slice(0, 12);

    await updateSceneImage(supabase, parsedInput.sceneId, {
      [cols.status]: "ready",
      [cols.variants]: merged,
      [cols.url]: parsedInput.imageUrl,
      [cols.error]: null,
    });
    revalidatePath(
      `/projects/${parsedInput.projectId}/scenes/${parsedInput.sceneId}`
    );
    return { frame: parsedInput.frame, url: parsedInput.imageUrl };
  });

/**
 * Edits an existing scene image with the AI editor. The compiled English
 * instruction comes from the client (Reposition form or free-text); we
 * never reinterpret it server-side. The result is appended to the scene's
 * variants list and selected as the active frame, exactly like an upload.
 *
 * Why client-compiled prompts:
 *   - Keeps this action SRP — orchestrate, don't author.
 *   - Lets the user see + tweak the exact instruction the model receives
 *     (preview pane in the dialog), no surprises.
 *
 * SOLID:
 *   - DIP : delegates to ImageEditor via the registry. Swapping Nano Banana
 *     for another image editor (Imagen, GPT-Image-1, …) is a registry edit,
 *     no caller change.
 */
const imageEditorIds = Object.keys(imageEditors) as [
  ImageEditorId,
  ...ImageEditorId[]
];

/**
 * Resolve the SceneKeyframeReference.kind we should pass to the generator
 * from an EditImageReference. Priority: client-supplied `kind` (most
 * trustworthy — comes from the catalog), then a sensible fallback from
 * `role`. 'gallery' refs map to 'continuity' because that's the closest
 * concept the generator understands.
 */
/** Regex-safe escape for arbitrary user-supplied strings (character names). */
function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function refKind(
  r: EditImageReference
): "character" | "location" | "continuity" {
  if (r.kind === "character") return "character";
  if (r.kind === "location") return "location";
  if (r.kind === "gallery") return "continuity";
  // Legacy callers may not set `kind`. Fall back to role heuristics.
  if (r.role === "composition") return "location";
  return "character";
}

/** Lists every image editor with credentials configured in this deployment.
 *  Powers the picker in the SceneImageEditDialog. */
export const listImageEditorsAction = authActionClient
  .schema(z.object({}).optional())
  .action(async () => listConfiguredImageEditors());

export const editSceneImageAction = authActionClient
  .schema(
    z.object({
      sceneId: z.string().uuid(),
      projectId: z.string().uuid(),
      frame: z.enum(["start", "end"]).default("start"),
      /** English instruction, already compiled by the client. */
      instruction: z.string().min(1).max(4000),
      /** Optional reference images to merge in (e.g. character photo when
       *  the user asks to add @Marie). */
      references: z
        .array(
          z.object({
            imageUrl: z.string().min(1),
            label: z.string().min(1).max(120),
            description: z.string().max(240).optional(),
            role: z
              .enum(["general", "pose", "identity", "lighting", "composition"])
              .optional(),
            /** Origin of this ref — the catalog kind for character / location
             *  picks, or 'gallery' for cross-scene picks. Used downstream to
             *  build a correct legend (Person vs Location vs anchor frame)
             *  without guessing from `role`. */
            kind: z.enum(["character", "location", "gallery"]).optional(),
          })
        )
        .max(6)
        .optional(),
      /** Default true. When true, the server loads every character /
       *  location actively named in this scene's text and injects their
       *  reference photo as a typed identity ref BEFORE the call — the
       *  model thus keeps faces / outfits / decor consistent without the
       *  user having to remember to pick them. The caller can opt out
       *  (e.g. when running a stylistic edit that should NOT preserve
       *  identity). */
      autoInjectCast: z.boolean().optional().default(true),
      aspectRatio: z.enum(["9:16", "16:9", "1:1"]).optional(),
      /** Which editor to use. Defaults to the env-configured DEFAULT_IMAGE_EDITOR. */
      editorId: z.enum(imageEditorIds).optional(),
      /** When true, the server ignores the existing image for this frame and
       *  generates a new one from scratch using the generator. */
      ignoreSource: z.boolean().optional(),
    })
  )
  .action(async ({ parsedInput }) => {
    const supabase = await createSupabaseClient();
    const cols = FRAME_COLS[parsedInput.frame];

    // 1. Load the scene data for identity anchoring + check current source.
    const { data: row, error } = await supabase
      .from("scenes")
      // biome-ignore lint/suspicious/noExplicitAny: per-frame cols pending gen-types
      .select(
        `${cols.url}, ${cols.variants}, action, dialogue, action_plan, series_id` as any
      )
      .eq("id", parsedInput.sceneId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    // biome-ignore lint/suspicious/noExplicitAny: untyped row
    const sceneRow = row as any;

    // Determine sourceUrl: ignore it if the user explicitly asked to start fresh.
    const sourceUrl: string | null = parsedInput.ignoreSource
      ? null
      : sceneRow?.[cols.url] ?? null;

    // 2. Auto-inject the active cast as identity refs.
    //
    // Old behaviour (pre 2026-05-11):
    //   - scanned scene.action/dialogue/action_plan for any character name,
    //     pushed them all as identity refs,
    //   - if NONE matched → fallback: inject EVERY character of the series.
    //   - ran even when the user had explicitly checked their picks.
    //
    // That caused two visible bugs:
    //   - rendering strangers the user never selected (those characters were
    //     listed in the legend → the cast-lock clause whitelisted them →
    //     the model painted them in),
    //   - editing a single-person scene would suddenly add the whole cast.
    //
    // New rule (Fail-Fast / least-surprise):
    //   - If the user picked ≥1 character explicitly → respect them, no
    //     auto-injection at all (their selection IS the cast).
    //   - Else, if the user didn't opt out (autoInjectCast !== false):
    //       inject ONLY characters whose @Name appears in the compiled
    //       instruction. No silent fallback to "all".
    //   - autoInjectCast === false → no injection whatsoever.
    const userRefs: EditImageReference[] = parsedInput.references ?? [];
    const userPickedCharacter = userRefs.some((r) => r.kind === "character");
    const userRefUrls = new Set(userRefs.map((r) => r.imageUrl));
    let autoRefs: EditImageReference[] = [];

    const shouldAutoInject =
      parsedInput.autoInjectCast !== false &&
      !userPickedCharacter &&
      sceneRow.series_id;

    if (shouldAutoInject) {
      // Mention-detection scope = the compiled instruction (what the user
      // actually typed, including @-mentions inserted by the catalog
      // autocomplete). We do NOT look at scene.action/dialogue anymore —
      // those texts often list characters that aren't relevant to THIS
      // edit, which is what triggered the bug.
      const haystack = String(parsedInput.instruction ?? "").toLowerCase();

      const { data: chars } = await supabase
        .from("characters")
        .select("id, name, description, image_url" as any)
        .eq("series_id", sceneRow.series_id);

      const candidates = ((chars ?? []) as any[]).filter(
        (c) => c.image_url && !userRefUrls.has(c.image_url)
      );

      const mentioned = candidates.filter((c) => {
        const name = String(c.name).toLowerCase();
        // Match @Name or bare Name as a whole word.
        return (
          haystack.includes(`@${name}`) ||
          new RegExp(`\\b${escapeRegex(name)}\\b`, "i").test(haystack)
        );
      });

      autoRefs = mentioned.map((c) => ({
        imageUrl: c.image_url as string,
        label: c.name as string,
        description: c.description ?? "",
        role: "identity" as const,
        kind: "character" as const,
      }));
    }

    const MAX_REFS = 4;
    let mergedRefs: EditImageReference[] = [...userRefs, ...autoRefs];
    if (mergedRefs.length > MAX_REFS) {
      mergedRefs = mergedRefs.slice(0, MAX_REFS);
    }

    // 3. Run the provider.
    const editAuditContext = {
      sceneId: parsedInput.sceneId,
      operation: (sourceUrl ? "edit" : "edit-scratch") as
        | "edit"
        | "edit-scratch",
      frame: parsedInput.frame,
      editorId: parsedInput.editorId,
      instruction: parsedInput.instruction,
      ignoreSource: parsedInput.ignoreSource ?? false,
      sourceUrl: sourceUrl ?? undefined,
      userRefsCount: userRefs.length,
      autoRefsCount: autoRefs.length,
    };

    let result: { imageUrl: string; provider: string; notes?: string };
    if (sourceUrl) {
      // MODE: EDIT (Image-to-Image) — pass the source as the canvas.
      const editor = getImageEditor(parsedInput.editorId);
      result = await editor.edit({
        imageUrl: sourceUrl,
        instruction: parsedInput.instruction,
        references: mergedRefs,
        aspectRatio: parsedInput.aspectRatio ?? "9:16",
        auditContext: editAuditContext,
      });
    } else {
      // MODE: SCRATCH (compose a new image from refs + instruction).
      //
      // Routing matrix:
      //   editorId='openai-gpt-image-2' + refs≥1 → OpenAIImageEditor.edit()
      //     hits POST /v1/images/edits with N image[] parts. We promote the
      //     first ref to image[0] (canvas) and feed the rest as anchors.
      //     This is the only OpenAI endpoint that accepts visual refs.
      //   editorId='openai-gpt-image-2' + refs=0 → DALL-E 3 text-only via
      //     OpenAISceneImageGenerator. No refs → no canvas → fallback path.
      //   editorId='nano-banana-pro' → NanoBananaSceneImageGenerator which
      //     pushes every ref as inlineData multimodal. Native support.
      const useOpenAIEditor =
        parsedInput.editorId === "openai-gpt-image-2" && mergedRefs.length > 0;

      if (useOpenAIEditor) {
        const [canvasRef, ...anchorRefs] = mergedRefs;
        const editor = getImageEditor("openai-gpt-image-2");
        result = await editor.edit({
          imageUrl: canvasRef.imageUrl,
          instruction: parsedInput.instruction,
          references: anchorRefs,
          aspectRatio: parsedInput.aspectRatio ?? "9:16",
          auditContext: editAuditContext,
        });
      } else {
        const generator =
          parsedInput.editorId === "openai-gpt-image-2"
            ? openaiSceneGenerator
            : defaultSceneImageGenerator;
        const generatorResult = await generator.generate({
          prompt: parsedInput.instruction,
          references: mergedRefs.map((r) => ({
            label: r.label,
            description: r.description ?? "",
            imageUrl: r.imageUrl,
            kind: refKind(r),
          })),
          aspectRatio: parsedInput.aspectRatio ?? "9:16",
          auditContext: editAuditContext,
        });
        result = {
          imageUrl: generatorResult.imageUrl,
          provider: generatorResult.provider,
          notes: generatorResult.notes,
        };
      }
    }

    // 3.b. Audit log — without this it's impossible to tell from logs which
    //      sub-model actually ran (gpt-image-2 vs dall-e-3 vs nano-banana).
    console.info("[editSceneImage] route", {
      sceneId: parsedInput.sceneId,
      editorIdRequested: parsedInput.editorId,
      ignoreSource: parsedInput.ignoreSource ?? false,
      hasSource: Boolean(sourceUrl),
      userRefsCount: userRefs.length,
      autoRefsCount: autoRefs.length,
      mergedRefsCount: mergedRefs.length,
      mergedRefLabels: mergedRefs.map(
        (r) => `${r.label}(${r.role ?? "general"})`
      ),
      actualProvider: result.provider,
    });

    // 3. Persist as a new variant + select it. Same merge logic as the
    //    import action so the front-end can rely on a single shape.
    const prior: any[] = Array.isArray(sceneRow?.[cols.variants])
      ? sceneRow[cols.variants]
      : [];
    const merged = [
      { url: result.imageUrl, createdAt: Date.now() },
      ...prior.filter((v) => v?.url !== result.imageUrl),
    ].slice(0, 12);

    await updateSceneImage(supabase, parsedInput.sceneId, {
      [cols.status]: "ready",
      [cols.variants]: merged,
      [cols.url]: result.imageUrl,
      [cols.error]: null,
    });
    revalidatePath(
      `/projects/${parsedInput.projectId}/scenes/${parsedInput.sceneId}`
    );

    return {
      frame: parsedInput.frame,
      url: result.imageUrl,
      provider: result.provider,
      notes: result.notes,
    };
  });

/**
 * Lists every selected/variant frame across all scenes of the same episode
 * as the source scene — the user can then "borrow" any of those URLs as
 * the start or end frame of the current scene.
 *
 * Returned URLs are passed back through importSceneImageAction so they get
 * appended to the destination scene's variants and persisted as the chosen
 * frame. We do NOT mutate the source scene.
 *
 * Scope = same episode (cohérence narrative). If the user later wants
 * series-wide reuse, swap the `.eq('episode_id', …)` for `.eq('series_id', …)`.
 */
/**
 * One row in the gallery picker. Two flavours, discriminated by `origin` :
 *   - 'scene'                : a frame of another scene in the same episode.
 *   - 'character' / 'location' : a reference photo from the project's catalog.
 *
 * Mixing the two in a single feed lets the user pick freely from either
 * source in the same modal — fewer modals, fewer mental contexts.
 */
export interface EpisodeImageEntry {
  url: string;
  origin: "scene" | "character" | "location";
  // --- 'scene' fields ---
  sceneId?: string;
  sceneTitle?: string;
  sceneIndex?: number;
  episodeId?: string;
  episodeTitle?: string;
  episodeIndex?: number;
  frame?: "start" | "end";
  isSelected?: boolean;
  // --- catalog fields ---
  catalogId?: string;
  catalogName?: string;
  catalogDescription?: string;
}

export type EpisodeImageFilter =
  | "all"
  | "start"
  | "end"
  | "selected"
  | "character"
  | "location";

export interface EpisodeSceneMeta {
  sceneId: string;
  sceneIndex: number;
  sceneTitle: string;
  episodeId: string;
  episodeTitle: string;
  episodeIndex: number;
}

export interface EpisodeGalleryMeta {
  episodeId: string;
  episodeTitle: string;
  episodeIndex: number;
}

export interface PaginatedEpisodeImages {
  items: EpisodeImageEntry[];
  hasMore: boolean;
  /** Scenes returned on this page — the UI accumulates them across pages. */
  pageScenes: EpisodeSceneMeta[];
  totalSceneCount: number;
  allEpisodes: EpisodeGalleryMeta[];
  /** Episode of the scene from which the gallery was opened. */
  sourceEpisodeId: string;
}

function filterEpisodeImages(
  entries: EpisodeImageEntry[],
  filter: EpisodeImageFilter,
  filterSceneId?: string
): EpisodeImageEntry[] {
  let result: EpisodeImageEntry[];
  switch (filter) {
    case "all":
      result = entries;
      break;
    case "selected":
      result = entries.filter((e) => e.origin === "scene" && e.isSelected);
      break;
    case "start":
    case "end":
      result = entries.filter(
        (e) => e.origin === "scene" && e.frame === filter
      );
      break;
    case "character":
      result = entries.filter((e) => e.origin === "character");
      break;
    case "location":
      result = entries.filter((e) => e.origin === "location");
      break;
    default:
      result = entries;
  }
  if (filterSceneId) {
    result = result.filter((e) => e.sceneId === filterSceneId);
  }
  return result;
}

function sceneRowToMeta(
  r: {
    id: string;
    action?: string | null;
    order_index?: number | null;
    episode_id: string;
  },
  episodeMap: Map<string, { title: string; orderIndex: number }>,
  sceneIndexFallback: number,
): EpisodeSceneMeta {
  const sceneIndex = (r.order_index as number | null) ?? sceneIndexFallback;
  const ep = episodeMap.get(r.episode_id);
  return {
    sceneId: r.id,
    sceneIndex,
    sceneTitle: String(r.action ?? "").slice(0, 80) || `Scène ${sceneIndex}`,
    episodeId: r.episode_id,
    episodeTitle: ep?.title ?? "Épisode",
    episodeIndex: ep?.orderIndex ?? 1,
  };
}

/** Selected frame URLs only — no JSONB variants (fast paginated load). */
function buildSelectedSceneImageEntries(
  r: {
    id: string;
    action?: string | null;
    order_index?: number | null;
    episode_id: string;
    start_image_url?: string | null;
    end_image_url?: string | null;
  },
  episodeMap: Map<string, { title: string; orderIndex: number }>,
  sceneIndexFallback: number,
): EpisodeImageEntry[] {
  const meta = sceneRowToMeta(r, episodeMap, sceneIndexFallback);
  const out: EpisodeImageEntry[] = [];
  for (const frame of ["start", "end"] as const) {
    const url: string | null = r[`${frame}_image_url`] ?? null;
    if (!url) continue;
    out.push({
      origin: "scene",
      sceneId: meta.sceneId,
      sceneTitle: meta.sceneTitle,
      sceneIndex: meta.sceneIndex,
      episodeId: meta.episodeId,
      episodeTitle: meta.episodeTitle,
      episodeIndex: meta.episodeIndex,
      frame,
      url,
      isSelected: true,
    });
  }
  return out;
}

function buildSceneImageEntries(
  r: {
    id: string;
    action?: string | null;
    order_index?: number | null;
    episode_id: string;
    start_image_url?: string | null;
    end_image_url?: string | null;
    start_image_variants?: unknown;
    end_image_variants?: unknown;
  },
  episodeMap: Map<string, { title: string; orderIndex: number }>,
  sceneIndexFallback: number,
): EpisodeImageEntry[] {
  const sceneIndex = (r.order_index as number | null) ?? sceneIndexFallback;
  const sceneTitle =
    String(r.action ?? "").slice(0, 80) || `Scène ${sceneIndex}`;
  const ep = episodeMap.get(r.episode_id);
  const episodeId = r.episode_id;
  const episodeTitle = ep?.title ?? "Épisode";
  const episodeIndex = ep?.orderIndex ?? 1;
  const out: EpisodeImageEntry[] = [];

  for (const frame of ["start", "end"] as const) {
    const variants: { url?: string }[] = Array.isArray(r[`${frame}_image_variants`])
      ? (r[`${frame}_image_variants`] as { url?: string }[])
      : [];
    const selectedUrl: string | null = r[`${frame}_image_url`] ?? null;
    const seen = new Set<string>();
    for (const v of variants) {
      const url = v.url;
      if (!url || seen.has(url)) continue;
      seen.add(url);
      out.push({
        origin: "scene",
        sceneId: r.id,
        sceneTitle,
        sceneIndex,
        episodeId,
        episodeTitle,
        episodeIndex,
        frame,
        url,
        isSelected: url === selectedUrl,
      });
    }
    if (selectedUrl && !seen.has(selectedUrl)) {
      out.push({
        origin: "scene",
        sceneId: r.id,
        sceneTitle,
        sceneIndex,
        episodeId,
        episodeTitle,
        episodeIndex,
        frame,
        url: selectedUrl,
        isSelected: true,
      });
    }
  }
  return out;
}

export const listEpisodeImagesAction = authActionClient
  .schema(
    z.object({
      sceneId: z.string().uuid(),
      excludeCurrent: z.boolean().optional().default(true),
      /** Page index — one page = one batch of scenes (not individual images). */
      page: z.number().int().min(0).default(0),
      pageSize: z.number().int().min(1).max(50).default(15),
      filter: z
        .enum(["all", "start", "end", "selected", "character", "location"])
        .default("all"),
      /** Narrow results to a single scene (used by the scene-filter dropdown). */
      filterSceneId: z.string().uuid().optional(),
      /** Omit = épisode de la scène courante. 'all' = toute la série. uuid = épisode précis. */
      filterEpisodeId: z
        .union([z.string().uuid(), z.literal("all")])
        .optional(),
    })
  )
  .action(async ({ parsedInput }): Promise<PaginatedEpisodeImages> => {
    const supabase = await createSupabaseClient();

    const { data: src, error: srcErr } = await supabase
      .from("scenes")
      // biome-ignore lint/suspicious/noExplicitAny: typed cols pending gen-types
      .select("id, episode_id, series_id" as any)
      .eq("id", parsedInput.sceneId)
      .maybeSingle();
    if (srcErr) throw new Error(srcErr.message);
    // biome-ignore lint/suspicious/noExplicitAny: untyped row
    const srcRow = src as any;
    if (!srcRow?.series_id) {
      return {
        items: [],
        hasMore: false,
        pageScenes: [],
        totalSceneCount: 0,
        allEpisodes: [],
        sourceEpisodeId: "",
      };
    }

    const seriesId = srcRow.series_id as string;
    const sourceEpisodeId = srcRow.episode_id as string;
    const episodeFilterId =
      parsedInput.filterEpisodeId === "all"
        ? null
        : (parsedInput.filterEpisodeId ?? sourceEpisodeId);
    const lightSceneCols =
      "id, action, order_index, episode_id, start_image_url, end_image_url";

    // Catalog-only filters — no scene JSONB involved.
    if (
      parsedInput.filter === "character" ||
      parsedInput.filter === "location"
    ) {
      const [episodeRes, charsRes, locsRes] = await Promise.all([
        supabase
          .from("episodes")
          // biome-ignore lint/suspicious/noExplicitAny: typed cols pending gen-types
          .select("id, title, order_index" as any)
          .eq("series_id", seriesId)
          .order("order_index" as any, { ascending: true }),
        supabase
          .from("characters")
          // biome-ignore lint/suspicious/noExplicitAny: image_url pending gen-types
          .select("id, name, description, image_url" as any)
          .eq("series_id", seriesId),
        supabase
          .from("locations")
          // biome-ignore lint/suspicious/noExplicitAny: image_url pending gen-types
          .select("id, name, description, image_url" as any)
          .eq("series_id", seriesId),
      ]);
      if (episodeRes.error) throw new Error(episodeRes.error.message);

      const allEpisodes: EpisodeGalleryMeta[] = (
        // biome-ignore lint/suspicious/noExplicitAny: untyped rows
        (episodeRes.data ?? []) as any[]
      ).map((e) => ({
        episodeId: e.id as string,
        episodeTitle: e.title as string,
        episodeIndex: e.order_index as number,
      }));

      const catalogOut: EpisodeImageEntry[] = [];
      // biome-ignore lint/suspicious/noExplicitAny: untyped rows
      for (const c of (charsRes.data ?? []) as any[]) {
        if (!c.image_url) continue;
        catalogOut.push({
          origin: "character",
          url: c.image_url,
          catalogId: c.id,
          catalogName: c.name ?? "Personnage",
          catalogDescription: c.description ?? "",
        });
      }
      // biome-ignore lint/suspicious/noExplicitAny: untyped rows
      for (const l of (locsRes.data ?? []) as any[]) {
        if (!l.image_url) continue;
        catalogOut.push({
          origin: "location",
          url: l.image_url,
          catalogId: l.id,
          catalogName: l.name ?? "Lieu",
          catalogDescription: l.description ?? "",
        });
      }

      return {
        items: filterEpisodeImages(catalogOut, parsedInput.filter),
        hasMore: false,
        pageScenes: [],
        totalSceneCount: 0,
        allEpisodes,
        sourceEpisodeId,
      };
    }

    // Paginated scene query — selected URLs only, no JSONB.
    let sceneQuery = supabase
      .from("scenes")
      // biome-ignore lint/suspicious/noExplicitAny: typed cols pending gen-types
      .select(lightSceneCols as any, { count: "exact" })
      .eq("series_id", seriesId)
      .or("start_image_url.not.is.null,end_image_url.not.is.null")
      .order("episode_id" as any, { ascending: true })
      .order("order_index" as any, { ascending: true });

    if (episodeFilterId) {
      sceneQuery = sceneQuery.eq("episode_id", episodeFilterId);
    }

    if (parsedInput.excludeCurrent) {
      sceneQuery = sceneQuery.neq("id", parsedInput.sceneId);
    }
    if (parsedInput.filterSceneId) {
      sceneQuery = sceneQuery.eq("id", parsedInput.filterSceneId);
    } else if (parsedInput.filter === "start") {
      sceneQuery = sceneQuery.not("start_image_url", "is", null);
    } else if (parsedInput.filter === "end") {
      sceneQuery = sceneQuery.not("end_image_url", "is", null);
    }

    const sceneFrom = parsedInput.filterSceneId
      ? 0
      : parsedInput.page * parsedInput.pageSize;
    const sceneTo = parsedInput.filterSceneId
      ? 0
      : sceneFrom + parsedInput.pageSize - 1;

    const [episodeRes, scenePageRes] = await Promise.all([
      supabase
        .from("episodes")
        // biome-ignore lint/suspicious/noExplicitAny: typed cols pending gen-types
        .select("id, title, order_index" as any)
        .eq("series_id", seriesId)
        .order("order_index" as any, { ascending: true }),
      sceneQuery.range(sceneFrom, sceneTo),
    ]);

    if (episodeRes.error) throw new Error(episodeRes.error.message);
    if (scenePageRes.error) throw new Error(scenePageRes.error.message);

    const episodeMap = new Map<string, { title: string; orderIndex: number }>(
      // biome-ignore lint/suspicious/noExplicitAny: untyped rows
      ((episodeRes.data ?? []) as any[]).map((e) => [
        e.id as string,
        { title: e.title as string, orderIndex: e.order_index as number },
      ]),
    );

    // biome-ignore lint/suspicious/noExplicitAny: untyped rows
    const pageScenesRows = (scenePageRes.data ?? []) as any[];
    const pageScenes: EpisodeSceneMeta[] = pageScenesRows.map((r, i) =>
      sceneRowToMeta(r, episodeMap, (r.order_index as number | null) ?? i + 1),
    );

    const out: EpisodeImageEntry[] = [];
    for (let i = 0; i < pageScenesRows.length; i++) {
      out.push(
        ...buildSelectedSceneImageEntries(
          pageScenesRows[i],
          episodeMap,
          (pageScenesRows[i].order_index as number | null) ?? i + 1,
        ),
      );
    }

    // Catalog appended on first page only (lightweight, no JSONB).
    if (parsedInput.page === 0 && !parsedInput.filterSceneId) {
      const [charsRes, locsRes] = await Promise.all([
        supabase
          .from("characters")
          // biome-ignore lint/suspicious/noExplicitAny: image_url pending gen-types
          .select("id, name, description, image_url" as any)
          .eq("series_id", seriesId),
        supabase
          .from("locations")
          // biome-ignore lint/suspicious/noExplicitAny: image_url pending gen-types
          .select("id, name, description, image_url" as any)
          .eq("series_id", seriesId),
      ]);
      // biome-ignore lint/suspicious/noExplicitAny: untyped rows
      for (const c of (charsRes.data ?? []) as any[]) {
        if (!c.image_url) continue;
        out.push({
          origin: "character",
          url: c.image_url,
          catalogId: c.id,
          catalogName: c.name ?? "Personnage",
          catalogDescription: c.description ?? "",
        });
      }
      // biome-ignore lint/suspicious/noExplicitAny: untyped rows
      for (const l of (locsRes.data ?? []) as any[]) {
        if (!l.image_url) continue;
        out.push({
          origin: "location",
          url: l.image_url,
          catalogId: l.id,
          catalogName: l.name ?? "Lieu",
          catalogDescription: l.description ?? "",
        });
      }
    }

    const filtered = filterEpisodeImages(
      out,
      parsedInput.filter,
      parsedInput.filterSceneId,
    );

    const totalSceneCount = scenePageRes.count ?? pageScenesRows.length;
    const hasMore = parsedInput.filterSceneId
      ? false
      : sceneTo + 1 < totalSceneCount;

    const allEpisodes: EpisodeGalleryMeta[] = Array.from(episodeMap.entries())
      .map(([episodeId, ep]) => ({
        episodeId,
        episodeTitle: ep.title,
        episodeIndex: ep.orderIndex,
      }))
      .sort((a, b) => a.episodeIndex - b.episodeIndex);

    return {
      items: filtered,
      hasMore,
      pageScenes,
      totalSceneCount,
      allEpisodes,
      sourceEpisodeId,
    };
  });

/** Lazy-load all image variants for a single scene (JSONB — one row only). */
export const listSceneImageVariantsAction = authActionClient
  .schema(
    z.object({
      sourceSceneId: z.string().uuid(),
      targetSceneId: z.string().uuid(),
      filter: z
        .enum(["all", "start", "end", "selected"])
        .default("all"),
    }),
  )
  .action(async ({ parsedInput }): Promise<EpisodeImageEntry[]> => {
    const supabase = await createSupabaseClient();

    const { data: src, error: srcErr } = await supabase
      .from("scenes")
      // biome-ignore lint/suspicious/noExplicitAny: typed cols pending gen-types
      .select("series_id" as any)
      .eq("id", parsedInput.sourceSceneId)
      .maybeSingle();
    if (srcErr) throw new Error(srcErr.message);
    // biome-ignore lint/suspicious/noExplicitAny: untyped row
    const seriesId = (src as any)?.series_id as string | undefined;
    if (!seriesId) return [];

    const { data: row, error } = await supabase
      .from("scenes")
      .select(
        // biome-ignore lint/suspicious/noExplicitAny: typed cols pending gen-types
        "id, action, order_index, episode_id, series_id, start_image_url, end_image_url, start_image_variants, end_image_variants" as any,
      )
      .eq("id", parsedInput.targetSceneId)
      .eq("series_id", seriesId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    // biome-ignore lint/suspicious/noExplicitAny: untyped row
    if (!row) return [];

    const { data: episodeRows, error: epErr } = await supabase
      .from("episodes")
      // biome-ignore lint/suspicious/noExplicitAny: typed cols pending gen-types
      .select("id, title, order_index" as any)
      .eq("series_id", seriesId);
    if (epErr) throw new Error(epErr.message);

    const episodeMap = new Map<string, { title: string; orderIndex: number }>(
      // biome-ignore lint/suspicious/noExplicitAny: untyped rows
      ((episodeRows ?? []) as any[]).map((e) => [
        e.id as string,
        { title: e.title as string, orderIndex: e.order_index as number },
      ]),
    );

    const entries = buildSceneImageEntries(
      // biome-ignore lint/suspicious/noExplicitAny: untyped row
      row as any,
      episodeMap,
      // biome-ignore lint/suspicious/noExplicitAny: untyped row
      ((row as any).order_index as number | null) ?? 1,
    );

    return filterEpisodeImages(entries, parsedInput.filter);
  });

export const selectSceneImageAction = authActionClient
  .schema(
    z.object({
      sceneId: z.string().uuid(),
      projectId: z.string().uuid(),
      frame: z.enum(["start", "end"]).default("start"),
      url: z.string(),
    })
  )
  .action(async ({ parsedInput }) => {
    const supabase = await createSupabaseClient();
    const cols = FRAME_COLS[parsedInput.frame];
    await updateSceneImage(supabase, parsedInput.sceneId, {
      [cols.url]: parsedInput.url,
    });
    revalidatePath(
      `/projects/${parsedInput.projectId}/scenes/${parsedInput.sceneId}`
    );
    return { frame: parsedInput.frame, url: parsedInput.url };
  });

/**
 * The Omni grammar (<<<element_N>>>, <<<image_N>>>, ## References) only
 * makes sense to providers that receive the catalog reference photos in
 * parallel — currently only Nano Banana Pro for image generation.
 *
 * Video providers (Kling, Grok Imagine) only see ONE input image (the start
 * frame) plus the prompt. Leaving Omni placeholders in the motion prompt
 * confuses them — concretely, Kling animates the wrong character because
 * `<<<element_1>>>` is an opaque token to it.
 *
 * This helper "denormalises" the Omni-compiled prompt so video providers
 * see plain names in plain prose:
 *   - <<<element_N>>> / <<<image_N>>> → real character name
 *   - ## Cast and ## References sections are dropped entirely (they only
 *     describe the legend that a video model can't act on anyway)
 *
 * Called AFTER translation, since translators round-trip <<<...>>> tokens
 * unchanged so the indices still match the slot map.
 */
<<<<<<< HEAD
// `denormalizeOmniForVideo` lives in _domain/reposition-compiler.ts so
// both the productive animate action and the export pipeline can share
// it without dragging the data layer into the helper.
=======
function denormalizeOmniForVideo(
  prompt: string,
  slots: Array<{
    tag: string;
    kind: "element" | "image" | "voice";
    index: number;
    refId: string;
    label: string;
  }>
): string {
  // Build replacement map: element_N + image_N → character name. Use the
  // 'element' slot label for both since the 'image' label is suffixed with
  // "(réf. visuelle)" which we don't want in a video prompt.
  const tagToName = new Map<string, string>();
  const nameByIndex = new Map<number, string>();
  for (const s of slots) {
    if (s.kind === "element") {
      tagToName.set(s.tag, s.label);
      nameByIndex.set(s.index, s.label);
    }
  }
  // image_N maps back to the same character via index.
  for (const s of slots) {
    if (s.kind === "image") {
      const name = nameByIndex.get(s.index);
      if (name) tagToName.set(s.tag, name);
    }
  }
>>>>>>> 7db9430 (Améliore le pipeline de génération de scènes : export scene)


/**
 * Remove full Markdown sections (## Title ... until next ##) from a prompt.
 * Used to avoid duplicate dialogue blocks when we append a dedicated
 * dialogue/timeline section later in the motion prompt assembly.
 */
function stripMarkdownSections(prompt: string, sectionNames: string[]): string {
  if (!prompt.trim()) return prompt;
  if (sectionNames.length === 0) return prompt;
  const names = sectionNames
    .map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("|");
  const re = new RegExp(`^##\\s+(?:${names})\\b`, "i");
  const lines = prompt.split("\n");
  const kept: string[] = [];
  let skipping = false;
  for (const line of lines) {
    if (re.test(line.trim())) {
      skipping = true;
      continue;
    }
    if (/^##\s+/.test(line.trim())) {
      skipping = false;
    }
    if (!skipping) kept.push(line);
  }
  return kept.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/**
 * Compact Omni text body for Kling v3 Omni.
 *
 * Why: Kling Omni already receives visual anchors through image_list /
 * element_list. Sending the full compiler output (Cast + References legend)
 * wastes prompt budget and can exceed Kling's 2500-char cap.
 *
 * Keep only the sections that drive motion:
 *  - Action
 *  - Camera plan
 */
function buildCompactOmniPrompt(input: {
  prompt: string;
  compiled: { action: string; actionPlan: string; dialogue: string };
}): string {
  const parts: string[] = [];
  if (input.compiled.action.trim()) {
    parts.push("## Action", input.compiled.action.trim());
  }
  if (input.compiled.actionPlan.trim()) {
    parts.push("", "## Camera plan", input.compiled.actionPlan.trim());
  }
  const compact = parts.join("\n").trim();
  return compact.length > 0 ? compact : input.prompt;
}

async function updateSceneImage(
  supabase: Awaited<ReturnType<typeof createSupabaseClient>>,
  sceneId: string,
  // biome-ignore lint/suspicious/noExplicitAny: column types
  patch: Record<string, any>
): Promise<void> {
  const { error } = await supabase
    .from("scenes")
    // biome-ignore lint/suspicious/noExplicitAny: column types
    .update(patch as any)
    .eq("id", sceneId);
  if (error) throw new Error(`scenes image update: ${error.message}`);
}

/**
 * Build the prompt fed to Kling so that v3 + sound:on actually speaks the
 * scene's dialogue (and not just emits ambient noise).
 *
 * Format learned by trial: Kling responds best when each line is quoted
 * and prefixed by the speaker, with a final cue making the audio brief
 * explicit ("speaks the dialogue in French, lip-synced…").
 */
async function buildKlingPrompt({
  action,
  actionPlan,
  dialogue,
  durationSeconds,
}: {
  action: string;
  /** Free-text camera plan describing how to interpolate from start→end. */
  actionPlan: string;
  dialogue: string;
  durationSeconds: number;
}): Promise<string> {
  const { buildDialogueTimeline, renderTimelinePrompt } = await import(
    "@/app/(app-pages)/projects/_domain/dialogue-timeline"
  );

  const parts: string[] = [];
  // Camera plan takes priority — it's the user's explicit motion brief.
  // Action stays as scene context. Both feed Kling so it knows what to do
  // between the start frame and the end frame.
  if (actionPlan) {
    parts.push(`Camera plan: ${actionPlan}`);
  }
  if (action) {
    parts.push(action);
  } else if (!actionPlan) {
    parts.push("Subtle camera push-in, natural ambient motion.");
  }

  if (dialogue.trim().length > 0) {
    const timeline = buildDialogueTimeline(dialogue, durationSeconds);
    parts.push("");
    if (timeline) {
      // Strict per-turn timeline so Kling doesn't synthesize multiple
      // voices at once. Every line gets its own non-overlapping window.
      parts.push(renderTimelinePrompt(timeline));
      parts.push("");
      parts.push(
        "Audio direction: clear French dialogue, lip-synced to the speaker active in the current window. Strict turn-taking, never two voices at the same time. Minimal ambient between turns."
      );
    } else {
      parts.push("Audio: ambient soundscape matching the scene mood.");
    }
  } else {
    parts.push("Audio: ambient soundscape matching the scene mood.");
  }
  return parts.join("\n");
}

// ---------------------------------------------------------------------------
// Phase 2 — Animate the validated scene keyframe via Kling (image-to-video).
// ---------------------------------------------------------------------------

const sceneVideoProviderIds = Object.keys(videoProviders) as [
  VideoProviderId,
  ...VideoProviderId[]
];

export const animateSceneAction = authActionClient
  .schema(
    z.object({
      sceneId: z.string().uuid(),
      durationSeconds: z.number().int().min(1).max(15).optional(),
      aspectRatio: z
        .enum(["9:16", "16:9", "1:1", "4:3", "3:4", "3:2", "2:3"])
        .optional(),
      resolution: z.enum(["480p", "720p", "1080p"]).optional(),
      provider: z.enum(sceneVideoProviderIds).optional(),
    })
  )
  .action(async ({ parsedInput, ctx }) => {
    const supabase = await createSupabaseClient();

    // 1. Load the scene + the validated keyframe URL. The user MUST have
    //    selected a variant first (via Phase 1). If not, surface a clear
    //    error before we burn a Kling credit.
    const { data: row, error } = await supabase
      .from("scenes")
      // biome-ignore lint/suspicious/noExplicitAny: cols
      .select(
        "id, action, dialogue, action_plan, start_image_url, end_image_url, series_id, opening_beat_seconds, closing_beat_seconds, video_language, series:series(style)" as any
      )
      .eq("id", parsedInput.sceneId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!row) throw new Error("Scène introuvable.");
    // biome-ignore lint/suspicious/noExplicitAny: untyped row
    const scene = row as any;
    const videoLanguage = scene.video_language ?? "en";

    if (!scene.start_image_url) {
      throw new Error(
        "Aucune image de départ sélectionnée. Génère et sélectionne une variante en Phase 1 avant d'animer."
      );
    }
    // End frame is optional — when absent, Kling animates from the start
    // frame alone (no `image_tail`), driven purely by the camera plan.

    // 2. Compile through the Omni compiler so @-mentions and shot tags in
    //    action / actionPlan / dialogue get resolved to element_N tags
    //    consistent with what Phase 1 used for the keyframes.
    const { data: charsRows } = await supabase
      .from("characters")
      // biome-ignore lint/suspicious/noExplicitAny: image_url + kling_element_id
      .select(
        "id, name, description, image_url, kling_element_id, visual_descriptor" as any
      )
      .eq("series_id", scene.series_id);
    // biome-ignore lint/suspicious/noExplicitAny: untyped rows
    const characters = ((charsRows ?? []) as any[]).map((c) => ({
      id: c.id,
      name: c.name,
      description: c.description ?? "",
      imageUrl: c.image_url ?? null,
      visualDescriptor: c.visual_descriptor ?? null,
      klingElementId: c.kling_element_id ? String(c.kling_element_id) : null,
    }));
    const styleId: string = scene.series?.style ?? "natural";
    const omni = compileSceneToOmni({
      action: scene.action ?? "",
      actionPlan: scene.action_plan ?? "",
      dialogue: scene.dialogue ?? "",
      characters,
      style: stylePresetById(styleId) ?? null,
    });

    // 3. Translate the visual blocks (action + camera plan) into English
    //    before composing the motion prompt. Kling-v3 follows English
    //    cinematic instructions noticeably better than French. The
    //    Tout est traduit en anglais : Cast / Style / Action / Camera plan /
    //    Dialogue / References. On rajoute en queue une timeline par tour
    //    de parole (en EN) pour aider Kling à pacer la parole + une directive
    //    audio finale.
    const dialogueRawFr = (scene.dialogue ?? "").trim();
    // Resolve the provider early so we can decide whether to denormalise.
    // Providers that consume Omni grammar natively (Kling v3 Omni) keep
    // the <<<element_N>>> / <<<image_N>>> tags intact; everything else
    // gets the plain-text fallback below.
    const earlyProvider = getVideoProvider(
      parsedInput.provider as VideoProviderId | undefined
    );
    // Denormalise BEFORE translation — operating on the FR prompt is the
    // only reliable point because:
    //   1. The ## Cast / ## References headers are guaranteed present in
    //      FR (the translator sometimes drops Markdown headers, breaking
    //      the strip regex).
    //   2. Tokens like <<<element_1>>> are sometimes "explained" by the
    //      translator with the name appended next to them ("Ibrahim
    //      <<<element_1>>>"), which then post-substitute to "Ibrahim
    //      Ibrahim". Killing tokens upstream eliminates the doubling.
    const omniPromptForVideoFr = earlyProvider.capabilities.supportsOmniGrammar
      ? earlyProvider.id === "kling-v3-omni"
        ? buildCompactOmniPrompt(omni)
        : omni.prompt
      : denormalizeOmniForVideo(omni.prompt, omni.slots);
    const visualPromptFr = stripMarkdownSections(omniPromptForVideoFr, [
      "Dialogue",
    ]);
    const descriptorsToTranslate = characters
      .filter((c) => c.visualDescriptor)
      .map((c) => c.visualDescriptor as string);

    const [omniPromptForVideo, dialogueEn] = await Promise.all([
<<<<<<< HEAD
      translateToEnglish(ctx.userId, omniPromptForVideoFr).catch((e) => {
=======
      translateToEnglish(translator, visualPromptFr).catch((e) => {
>>>>>>> 7db9430 (Améliore le pipeline de génération de scènes : export scene)
        console.warn("Translation failed for omni prompt:", e);
        return visualPromptFr;
      }),
      dialogueRawFr && videoLanguage === "en"
        ? translateToEnglish(ctx.userId, dialogueRawFr).catch((e) => {
            console.warn("Translation failed for dialogue:", e);
            return dialogueRawFr;
          })
        : Promise.resolve(dialogueRawFr),
    ]);

    // Use a simple cache to avoid redundant translations of the same descriptor
    const translationCache = new Map<string, string>();
    const translatedDescriptors = await Promise.all(
      descriptorsToTranslate.map(async (d) => {
        if (translationCache.has(d)) return translationCache.get(d)!;
        try {
          const t = await translateToEnglish(ctx.userId, d);
          translationCache.set(d, t);
          return t;
        } catch (e) {
          console.warn("Translation failed for visual descriptor:", e);
          return d; // Fallback to original
        }
      })
    );

    // Map back translated descriptors to the character objects
    let descriptorIdx = 0;
    for (const char of characters) {
      if (char.visualDescriptor) {
        char.visualDescriptor =
          translatedDescriptors[descriptorIdx++] || char.visualDescriptor;
      }
    }
    const { buildDialogueTimeline, renderTimelinePrompt } = await import(
      "@/app/(app-pages)/projects/_domain/dialogue-timeline"
    );
    const openingBeat = Number(scene.opening_beat_seconds ?? 0) || 0;
    const closingBeat = Number(scene.closing_beat_seconds ?? 0) || 0;
    const isKlingOmni = earlyProvider.id === "kling-v3-omni";
    const motionParts: string[] = [omniPromptForVideo];

    // Cast lock — derived from the catalog characters that appear in the
    // scene text. Kling / Grok only see the start frame as input, so
    // without this clause they happily invent waiters, passersby and
    // doormen when the action mentions a public setting like a restaurant
    // (test report 2026-04-30 — strangers in the animated output).
    const castNames = (omni.slots ?? [])
      .filter((s) => s.kind === "element")
      .map((s) => s.label);

    if (isKlingOmni) {
      // Omni gets references through image_list/element_list. Keep text concise
      // to stay under Kling's strict 2500-char prompt limit.
      if (castNames.length > 0) {
        motionParts.push(
          "",
          `Cast lock: ONLY ${castNames.join(
            ", "
          )}. Keep exact identities and outfits identical to the subjects already visible in the input first frame from start to finish. Do NOT revert to catalog/base outfits. No extra people.`
        );
      }
      if (dialogueEn) {
        motionParts.push(
          "",
          `Audio: clear ${
            videoLanguage === "fr" ? "French" : "English"
          } dialogue, strict turn-taking, lip-sync each active speaker, no overlap.`
        );
      } else if (openingBeat > 0 || closingBeat > 0) {
        motionParts.push(
          "",
          `Pacing: hold ${openingBeat}s silent opening and ${closingBeat}s silent ending.`
        );
      } else {
        motionParts.push(
          "",
          "Audio: ambient soundscape matching the scene mood."
        );
      }
    } else {
      if (castNames.length > 0) {
        motionParts.push(
          "",
          `Cast lock: the people in this video are ONLY ${castNames.join(
            ", "
          )} — exactly the subjects already visible in the input image. Do NOT introduce new persons (no waiters, no passersby, no bystanders, no doormen, no strangers). Same identities throughout the clip — keep their faces, hair and outfits identical to the input frame from start to finish.`
        );
      }

      if (dialogueEn) {
        const timeline = buildDialogueTimeline(
          dialogueEn,
          parsedInput.durationSeconds ?? 5,
          { openingBeatSeconds: openingBeat, closingBeatSeconds: closingBeat }
        );
        if (timeline) {
          motionParts.push("", renderTimelinePrompt(timeline));
          motionParts.push(
            "",
            `Audio direction: clear ${
              videoLanguage === "fr" ? "French" : "English"
            } dialogue, lip-synced to the speaker active in the current window. Strict turn-taking — each line lands inside its assigned window, never two voices at once. Silent beats are TRUE silence (no music sting, no foley spike) — the frame holds and characters breathe. Minimal ambient between turns.`
          );
        } else {
          motionParts.push(
            "",
            "Audio: ambient soundscape matching the scene mood."
          );
        }
      } else if (openingBeat > 0 || closingBeat > 0) {
        motionParts.push(
          "",
          `Pacing: hold ${openingBeat}s of silence at the start and ${closingBeat}s of silence at the end. Ambient soundscape only, no speech.`
        );
      } else {
        motionParts.push(
          "",
          "Audio: ambient soundscape matching the scene mood."
        );
      }
    }
    motionParts.push(
      "",
      "Camera rule: avoid a static locked-off shot unless the camera plan explicitly asks for fixed framing. Prefer subtle cinematic motion (micro push-in, gentle pan, or motivated reframing)."
    );
    const motionPrompt = isKlingOmni
      ? trimPromptForKlingOmni(motionParts.join("\n"))
      : motionParts.join("\n");

    const tokens = estimateTokenCount(motionPrompt);
    if (tokens > 500) {
      console.warn(
        `⚠️  Kling prompt > 500 tokens (${tokens}). Best-practice ceiling exceeded — Kling may drop tail content.`
      );
    }

    // 3. Mark scene as queued before the call. We persist the picked
    //    duration so the SRT/VTT subtitle generator can rebuild the
    //    exact same timeline that was fed into the Kling prompt.
    await updateSceneVideo(supabase, parsedInput.sceneId, {
      video_status: "queued",
      video_provider: parsedInput.provider ?? null,
      video_error: null,
      video_duration_seconds: parsedInput.durationSeconds ?? 5,
    });

    // 4. Collect the cast's reference photos. Providers that support
    //    multi-image natively (Grok Imagine, Kling v1-6 elements via the
    //    dual-mode adapter) consume them directly. Providers that don't
    //    trigger a Nano Banana fallback below — we bake the identities
    //    into the keyframe BEFORE animating so the engine sees the right
    //    faces even though it can't accept refs as a separate field.
    const castWithPhotos = (omni.slots ?? [])
      .filter((s) => s.kind === "element")
      .map((s) => characters.find((c) => c.id === s.refId))
      .filter((c): c is (typeof characters)[number] =>
        Boolean(c && c.imageUrl)
      );
    const castReferenceUrls = castWithPhotos.map((c) => c.imageUrl as string);

    const provider = earlyProvider;

    // 4b. FALLBACK : when the picked provider declares it does NOT support
    //     reference images natively, run an upstream Nano Banana edit to
    //     compose a keyframe that already contains the cast (faces /
    //     outfits anchored from their catalog photos). This is the
    //     "couches multi-image" workaround for providers without native
    //     multi-image support (Kling v3 with KLING_PREFER_V3=true, or any
    //     future provider).
    let keyframeUrl: string = scene.start_image_url;
    let castRefsForProvider: string[] | undefined =
      castReferenceUrls.length > 0 ? castReferenceUrls : undefined;
    let labelledRefsForProvider:
      | Array<{
          url: string;
          label: string;
          kind: "character" | "location";
          libraryElementId?: string;
        }>
      | undefined =
      castWithPhotos.length > 0
        ? castWithPhotos.map((c) => ({
            url: c.imageUrl as string,
            label: c.name,
            kind: "character" as const,
            visualDescriptor: c.visualDescriptor ?? undefined,
            // When the character has been pushed to the Kling library,
            // pass its element_id so the Omni provider routes it via
            // element_list (cached embedding) instead of image_list URL.
            libraryElementId:
              (c as { klingElementId?: string | null }).klingElementId ??
              undefined,
          }))
        : undefined;
    if (
      castWithPhotos.length > 0 &&
      provider.capabilities.supportsReferenceImages === false
    ) {
      try {
        const editor = getImageEditor();
        const composeInstruction = [
          "Place the named subjects into THIS scene image, using their reference photos as exact identity anchors (face, hair, outfit).",
          "Keep the existing decor, lighting, time of day, and overall framing intact.",
          "Pose / placement should match the action described below — no other people, no extras, no waiters, no bystanders.",
          "",
          `Action: ${String(scene.action ?? "").trim() || "(see camera plan)"}`,
          `Camera plan: ${String(scene.action_plan ?? "").trim() || "(none)"}`,
        ].join("\n");
        const composed = await editor.edit({
          imageUrl: scene.start_image_url,
          instruction: composeInstruction,
          aspectRatio: (parsedInput.aspectRatio as any) ?? "9:16",
          references: castWithPhotos.map((c) => ({
            imageUrl: c.imageUrl as string,
            label: c.name,
            description:
              c.description.trim().length > 0
                ? c.description.trim().slice(0, 120)
                : "Personnage du projet (réf. visuelle)",
            role: "identity" as const,
          })),
          auditContext: {
            sceneId: parsedInput.sceneId,
            operation: "keyframe-compose",
            frame: "start",
            instruction: composeInstruction,
            sourceUrl: scene.start_image_url,
            userRefsCount: castWithPhotos.length,
          },
        });
        keyframeUrl = composed.imageUrl;
        // The provider can't use refs separately — drop them so the
        // adapter sticks to single-image mode with the enriched frame.
        castRefsForProvider = undefined;
        labelledRefsForProvider = undefined;
        // Persist the composed keyframe as a new "start" variant so the
        // user sees what was actually fed to the video engine.
        try {
          const { data: existingRow } = await supabase
            .from("scenes")
            // biome-ignore lint/suspicious/noExplicitAny: per-frame col
            .select("start_image_variants" as any)
            .eq("id", parsedInput.sceneId)
            .maybeSingle();
          // biome-ignore lint/suspicious/noExplicitAny: untyped row
          const prior: any[] = Array.isArray(
            (existingRow as any)?.start_image_variants
          )
            ? (existingRow as any).start_image_variants
            : [];
          const merged = [
            { url: keyframeUrl, createdAt: Date.now() },
            ...prior.filter((v) => v?.url !== keyframeUrl),
          ].slice(0, 12);
          await updateSceneImage(supabase, parsedInput.sceneId, {
            start_image_variants: merged,
            start_image_url: keyframeUrl,
            start_image_status: "ready",
            start_image_error: null,
          });
          console.log(
            `[animate] keyframe pre-composed (provider ${provider.id} doesn't support refs) with ${castWithPhotos.length} cast ref(s):`,
            castWithPhotos.map((c) => c.name).join(", ")
          );
        } catch (persistErr) {
          console.warn(
            "[animate] failed to persist pre-composed keyframe:",
            persistErr
          );
        }
      } catch (editErr) {
        console.warn(
          "[animate] keyframe pre-composition failed, animating with original:",
          editErr instanceof Error ? editErr.message : editErr
        );
      }
    }

    // 5. Dispatch through the AI registry (default: Kling).
    //    Each adapter is responsible for translating its inputs into the
    //    shape its provider expects (e.g. data URL → HTTPS upload for
    //    Seedance / BytePlus ARK). The orchestrator stays provider-agnostic.
    const animateInput = {
      imageUrl: keyframeUrl,
      endImageUrl: scene.end_image_url ?? undefined,
      referenceImageUrls: castRefsForProvider,
      references: labelledRefsForProvider,
      motionPrompt,
      durationSeconds: parsedInput.durationSeconds ?? 5,
      aspectRatio: parsedInput.aspectRatio ?? "9:16",
      resolution: parsedInput.resolution,
    } as const;

    logVideoGeneration({
      sceneId: parsedInput.sceneId,
      provider: provider.id,
      durationSeconds: parsedInput.durationSeconds ?? 5,
      aspectRatio: parsedInput.aspectRatio ?? "9:16",
      characters,
      omniPromptFr: omniPromptForVideoFr,
      omniPromptEn: omniPromptForVideo,
      motionPrompt,
      estimatedTokens: tokens,
      animateInput,
      result: { provider: provider.id, status: "queued", jobId: undefined },
    }).catch((e) => console.error("[video-log]", e));

    // 5. Pre-flight credit check + hold. Refused up-front when the user
    //    can't afford the op — better UX than firing the worker for it
    //    to fail mid-pipeline. The hold_tx_id is threaded to the worker
    //    so it can commit on success / refund on failure.
    const durationForCost = parsedInput.durationSeconds ?? 5;
    const providerUsd = estimateVideoCost(provider.id, durationForCost) ?? 0;
    const traceId = newTraceId();
    logger.info({
      source: "action",
      event: "action.animate_scene.started",
      user_id: ctx.userId,
      scene_id: parsedInput.sceneId,
      series_id: scene.series_id,
      provider: provider.id,
      trace_id: traceId,
      status: "started",
      metadata: {
        duration_seconds: durationForCost,
        aspect_ratio: parsedInput.aspectRatio,
        resolution: parsedInput.resolution,
      },
    });
    let creditHoldTxId: string | undefined;
    try {
      const hold = await holdCredits({
        user_id: ctx.userId,
        operation: "video_gen",
        provider_cost_usd: providerUsd,
        provider: provider.id,
        model: provider.id,
        ref_kind: "scene",
        ref_id: parsedInput.sceneId,
        description: `Animate scene (${provider.id}, ${durationForCost}s)`,
        metadata: {
          aspect_ratio: parsedInput.aspectRatio ?? "9:16",
          resolution: parsedInput.resolution,
          trace_id: traceId,
        },
      });
      creditHoldTxId = hold.tx_id;
    } catch (err) {
      if (err instanceof InsufficientCreditsError) {
        await updateSceneVideo(supabase, parsedInput.sceneId, {
          video_status: "idle",
          video_error: err.message,
        });
        throw new Error(err.message);
      }
      throw err;
    }

    // 6. Hand off to Inngest. The worker (`generate-scene-video`) runs the
    //    provider, polls, persists the final state on the scene row, and
    //    records cost + catalog entry. The action returns immediately —
    //    Realtime / pollSceneVideoAction surfaces progress.
    await inngest.send({
      name: "scene/video.requested",
      data: {
        user_id: ctx.userId,
        scene_id: parsedInput.sceneId,
        series_id: scene.series_id,
        provider: provider.id,
        motion_prompt: motionPrompt,
        start_image_url: keyframeUrl,
        end_image_url: scene.end_image_url ?? undefined,
        references: labelledRefsForProvider,
        duration_seconds: durationForCost,
        aspect_ratio: parsedInput.aspectRatio ?? "9:16",
        resolution: parsedInput.resolution,
        language: videoLanguage,
        credit_hold_tx_id: creditHoldTxId,
        trace_id: traceId,
      },
    });

    revalidatePath(
      `/projects/${scene.series_id}/scenes/${parsedInput.sceneId}`
    );
    revalidatePath(`/projects/${scene.series_id}`);
    // Backwards-compatible return shape — UI still reads jobId/videoUrl/
    // error from this object. Terminal fields land on the row later via
    // the Inngest worker (Realtime updates the panel).
    const queued: {
      provider: string;
      status: SceneVideoStatus;
      sceneId: string;
      jobId: string | undefined;
      videoUrl: string | undefined;
      error: string | undefined;
    } = {
      provider: provider.id,
      status: "queued",
      sceneId: parsedInput.sceneId,
      jobId: undefined,
      videoUrl: undefined,
      error: undefined,
    };
    return queued;
  });

/**
 * Bulk Phase 2: fire Kling submits for every scene in an episode that has
 * a validated keyframe and isn't already animated / processing. The Kling
 * provider returns 'queued' + jobId immediately, so we kick all submits in
 * parallel — the existing per-scene polling UI takes over from there.
 *
 * Concurrency = 2 to keep parallel-task quota errors at bay (Kling 1303).
 */
export const animateEpisodeAction = authActionClient
  .schema(
    z.object({
      episodeId: z.string().uuid(),
      durationSeconds: z.number().int().min(3).max(15).optional(),
      aspectRatio: z.enum(["9:16", "16:9", "1:1"]).optional(),
      provider: z.string().optional(),
    })
  )
  .action(async ({ parsedInput, ctx }) => {
    const supabase = await createSupabaseClient();

    const { data: episodeRow, error: epErr } = await supabase
      .from("episodes")
      .select("series_id")
      .eq("id", parsedInput.episodeId)
      .maybeSingle();
    if (epErr) throw new Error(epErr.message);
    if (!episodeRow) throw new Error("Épisode introuvable.");
    const projectId = episodeRow.series_id as string;

    const { data: sceneRows, error: scenesErr } = await supabase
      .from("scenes")
      // biome-ignore lint/suspicious/noExplicitAny: cols pending sync
      .select(
        "id, action, dialogue, action_plan, start_image_url, end_image_url, video_status, series_id, created_at, opening_beat_seconds, closing_beat_seconds, video_language" as any
      )
      .eq("episode_id", parsedInput.episodeId)
      .order("created_at", { ascending: true });
    if (scenesErr) throw new Error(scenesErr.message);

    // Project cast + style — shared by every scene in the episode, loaded
    // once so each Kling submit can reuse the same omni compilation context.
    const { data: charsRows } = await supabase
      .from("characters")
      // biome-ignore lint/suspicious/noExplicitAny: image_url
      .select("id, name, description, image_url, visual_descriptor" as any)
      .eq("series_id", projectId);
    // biome-ignore lint/suspicious/noExplicitAny: untyped rows
    const characters = ((charsRows ?? []) as any[]).map((c) => ({
      id: c.id,
      name: c.name,
      description: c.description ?? "",
      imageUrl: c.image_url ?? null,
      visualDescriptor: c.visual_descriptor ?? null,
    }));
    const { data: seriesRow } = await supabase
      .from("series")
      // biome-ignore lint/suspicious/noExplicitAny: style col
      .select("style" as any)
      .eq("id", projectId)
      .maybeSingle();
    const style =
      // biome-ignore lint/suspicious/noExplicitAny: untyped row
      stylePresetById((seriesRow as any)?.style ?? "natural") ?? null;

    // biome-ignore lint/suspicious/noExplicitAny: untyped rows
    const scenes = ((sceneRows ?? []) as any[]).filter((s) => {
      // Start frame is mandatory; end frame is optional (Kling animates
      // from the start alone when no tail is provided).
      if (!s.start_image_url) return false;
      // Skip scenes already in flight or done. The user can re-animate one
      // by one if they want a different result.
      if (s.video_status === "queued" || s.video_status === "processing")
        return false;
      if (s.video_status === "ready") return false;
      return true;
    });

    const queued: Array<{ sceneId: string; jobId: string | null }> = [];
    const errors: Array<{ sceneId: string; message: string }> = [];

    const provider = getVideoProvider(
      parsedInput.provider as VideoProviderId | undefined
    );
    const aspectRatio = parsedInput.aspectRatio ?? "9:16";
    const duration = parsedInput.durationSeconds ?? 10;

    // Pre-translate all character visual descriptors for the entire episode
    const descriptorsToTranslate = characters
      .filter((c) => c.visualDescriptor)
      .map((c) => c.visualDescriptor as string);

    if (descriptorsToTranslate.length > 0) {
      const translationCache = new Map<string, string>();
      const translated = await Promise.all(
        descriptorsToTranslate.map(async (d) => {
          if (translationCache.has(d)) return translationCache.get(d)!;
          try {
            const t = await translateToEnglish(ctx.userId, d);
            translationCache.set(d, t);
            return t;
          } catch (e) {
            console.warn("Bulk: translation failed for visual descriptor:", e);
            return d; // Fallback
          }
        })
      );
      let idx = 0;
      for (const char of characters) {
        if (char.visualDescriptor) {
          char.visualDescriptor = translated[idx++] || char.visualDescriptor;
        }
      }
    }

    const queue = [...scenes];
    const workers = Array.from(
      { length: Math.min(2, queue.length) },
      async () => {
        while (queue.length > 0) {
          const scene = queue.shift();
          if (!scene) break;
          try {
            const omni = compileSceneToOmni({
              action: String(scene.action ?? ""),
              actionPlan: String(scene.action_plan ?? ""),
              dialogue: String(scene.dialogue ?? ""),
              characters,
              style,
            });
            const dialogueRawFr = String(scene.dialogue ?? "").trim();
            // Denormalise on FR text BEFORE translation (cf. animateSceneAction
            // — same reasoning : the translator drops Markdown headers and
            // sometimes annotates tokens with names, both of which break the
            // post-translation pass).
            const omniPromptForVideoFr = provider.capabilities
              .supportsOmniGrammar
              ? provider.id === "kling-v3-omni"
                ? buildCompactOmniPrompt(omni)
                : omni.prompt
              : denormalizeOmniForVideo(omni.prompt, omni.slots);
            const videoLanguage = scene.video_language ?? "en";

            const [omniPromptForVideo, dialogueEn] = await Promise.all([
              translateToEnglish(ctx.userId, omniPromptForVideoFr),
              dialogueRawFr && videoLanguage === "en"
                ? translateToEnglish(ctx.userId, dialogueRawFr)
                : Promise.resolve(dialogueRawFr),
            ]);
            const { buildDialogueTimeline, renderTimelinePrompt } =
              await import(
                "@/app/(app-pages)/projects/_domain/dialogue-timeline"
              );
            const openingBeat = Number(scene.opening_beat_seconds ?? 0) || 0;
            const closingBeat = Number(scene.closing_beat_seconds ?? 0) || 0;
            const isKlingOmni = provider.id === "kling-v3-omni";
            const motionParts: string[] = [omniPromptForVideo];

            // Same cast-lock clause as in animateSceneAction — keeps Kling /
            // Grok from inventing strangers when animating each scene.
            const castNames = (omni.slots ?? [])
              .filter((s) => s.kind === "element")
              .map((s) => s.label);

            if (isKlingOmni) {
              if (castNames.length > 0) {
                motionParts.push(
                  "",
                  `Cast lock: ONLY ${castNames.join(
                    ", "
                  )}. Keep exact identities and outfits. No extra people.`
                );
              }
              if (dialogueEn) {
                motionParts.push(
                  "",
                  `Audio: clear ${
                    videoLanguage === "fr" ? "French" : "English"
                  } dialogue, strict turn-taking, lip-sync each active speaker, no overlap.`
                );
              } else if (openingBeat > 0 || closingBeat > 0) {
                motionParts.push(
                  "",
                  `Pacing: hold ${openingBeat}s silent opening and ${closingBeat}s silent ending.`
                );
              } else {
                motionParts.push(
                  "",
                  "Audio: ambient soundscape matching the scene mood."
                );
              }
            } else {
              if (castNames.length > 0) {
                motionParts.push(
                  "",
                  `Cast lock: the people in this video are ONLY ${castNames.join(
                    ", "
                  )} — exactly the subjects already visible in the input image. Do NOT introduce new persons (no waiters, no passersby, no bystanders, no doormen, no strangers). Same identities throughout the clip — keep their faces, hair and outfits identical to the input frame from start to finish.`
                );
              }

              if (dialogueEn) {
                const timeline = buildDialogueTimeline(dialogueEn, duration, {
                  openingBeatSeconds: openingBeat,
                  closingBeatSeconds: closingBeat,
                });
                if (timeline) {
                  motionParts.push("", renderTimelinePrompt(timeline));
                  motionParts.push(
                    "",
                    `Audio direction: clear ${
                      videoLanguage === "fr" ? "French" : "English"
                    } dialogue, lip-synced to the speaker active in the current window. Strict turn-taking — each line lands inside its assigned window, never two voices at once. Silent beats are TRUE silence (no music sting, no foley spike) — the frame holds and characters breathe. Minimal ambient between turns.`
                  );
                } else {
                  motionParts.push(
                    "",
                    "Audio: ambient soundscape matching the scene mood."
                  );
                }
              } else if (openingBeat > 0 || closingBeat > 0) {
                motionParts.push(
                  "",
                  `Pacing: hold ${openingBeat}s of silence at the start and ${closingBeat}s of silence at the end. Ambient soundscape only, no speech.`
                );
              } else {
                motionParts.push(
                  "",
                  "Audio: ambient soundscape matching the scene mood."
                );
              }
            }
            const motionPrompt = isKlingOmni
              ? trimPromptForKlingOmni(motionParts.join("\n"))
              : motionParts.join("\n");
            const tokens = estimateTokenCount(motionPrompt);
            if (tokens > 500) {
              console.warn(
                `⚠️  Bulk: Kling prompt > 500 tokens (${tokens}) for scene ${scene.id}.`
              );
            }
            await updateSceneVideo(supabase, scene.id, {
              video_status: "queued",
              video_provider: provider.id,
              video_error: null,
              video_duration_seconds: duration,
            });

            // Per-scene credit hold + Inngest dispatch. Each scene's
            // hold is independent — if one scene runs out of credit
            // we mark it errored and continue with the rest.
            const providerUsd =
              estimateVideoCost(provider.id, duration) ?? 0;
            const traceId = newTraceId();
            let creditHoldTxId: string | undefined;
            try {
              const hold = await holdCredits({
                user_id: ctx.userId,
                operation: "video_gen",
                provider_cost_usd: providerUsd,
                provider: provider.id,
                model: provider.id,
                ref_kind: "scene",
                ref_id: scene.id,
                description: `Animate scene (bulk, ${provider.id}, ${duration}s)`,
                metadata: {
                  aspect_ratio: aspectRatio,
                  bulk: true,
                  episode_id: parsedInput.episodeId,
                  trace_id: traceId,
                },
              });
              creditHoldTxId = hold.tx_id;
            } catch (err) {
              if (err instanceof InsufficientCreditsError) {
                await updateSceneVideo(supabase, scene.id, {
                  video_status: "idle",
                  video_error: err.message,
                });
                errors.push({ sceneId: scene.id, message: err.message });
                continue;
              }
              throw err;
            }

            const references = (omni.slots ?? [])
              .filter((s) => s.kind === "element")
              .map((s) => {
                const char = characters.find((c) => c.id === s.refId);
                return char
                  ? {
                      url: char.imageUrl as string,
                      label: char.name,
                      kind: "character" as const,
                      visualDescriptor: char.visualDescriptor ?? undefined,
                    }
                  : null;
              })
              .filter((r): r is NonNullable<typeof r> => Boolean(r && r.url));

            await inngest.send({
              name: "scene/video.requested",
              data: {
                user_id: ctx.userId,
                scene_id: scene.id,
                series_id: projectId,
                provider: provider.id,
                motion_prompt: motionPrompt,
                start_image_url: scene.start_image_url,
                end_image_url: scene.end_image_url ?? undefined,
                references,
                duration_seconds: duration,
                aspect_ratio: aspectRatio,
                language: videoLanguage,
                credit_hold_tx_id: creditHoldTxId,
                trace_id: traceId,
              },
            });
            queued.push({ sceneId: scene.id, jobId: null });
          } catch (err) {
            const msg = err instanceof Error ? err.message : "Erreur inconnue";
            await updateSceneVideo(supabase, scene.id, {
              video_status: "error",
              video_error: msg,
            });
            errors.push({ sceneId: scene.id, message: msg });
          }
        }
      }
    );
    await Promise.all(workers);

    revalidatePath(`/projects/${projectId}`);
    return {
      queued: queued.length,
      skipped: (sceneRows?.length ?? 0) - scenes.length,
      errors,
    };
  });

/**
 * Export all Grok prompts for one episode as a single Markdown file.
 *
 * Source of truth is the existing payload logs written by logGrokPayload()
 * in `logs/video-generations/*_grok-payload.md`.
 */
export const exportEpisodeGrokPromptsAction = authActionClient
  .schema(
    z.object({
      episodeId: z.string().uuid(),
      projectId: z.string().uuid(),
    })
  )
  .action(async ({ parsedInput }) => {
    const supabase = await createSupabaseClient();
    return buildEpisodeGrokPromptsExport(supabase, parsedInput);
  });

export const exportSceneEpisodeGrokPromptsAction = authActionClient
  .schema(
    z.object({
      sceneId: z.string().uuid(),
      projectId: z.string().uuid(),
    })
  )
  .action(async ({ parsedInput }) => {
    const supabase = await createSupabaseClient();
    const { data: sceneRow, error: sceneErr } = await supabase
      .from("scenes")
      // biome-ignore lint/suspicious/noExplicitAny: episode_id pending sync
      .select("episode_id, series_id" as any)
      .eq("id", parsedInput.sceneId)
      .maybeSingle();
    if (sceneErr) throw new Error(sceneErr.message);
    // biome-ignore lint/suspicious/noExplicitAny: select is casted as any
    const row = (sceneRow ?? null) as any;
    if (!row) throw new Error("Scène introuvable.");
    if (row.series_id !== parsedInput.projectId) {
      throw new Error("Le projectId ne correspond pas à cette scène.");
    }
    if (!row.episode_id) {
      throw new Error("Cette scène n'est liée à aucun épisode.");
    }
    return buildEpisodeGrokPromptsExport(supabase, {
      episodeId: String(row.episode_id),
      projectId: parsedInput.projectId,
    });
  });

const grokPromptPreviewInputSchema = z.object({
  sceneId: z.string().uuid(),
  projectId: z.string().uuid(),
  action: z.string(),
  actionPlan: z.string().default(""),
  dialogue: z.string().default(""),
  startImageUrl: z.string().optional(),
  aspectRatio: z
    .enum(["9:16", "16:9", "1:1", "4:3", "3:4", "3:2", "2:3"])
    .default("9:16"),
});

type GrokPromptPreviewInput = z.infer<typeof grokPromptPreviewInputSchema>;

interface GrokPromptPreviewSource {
  sceneSlug: string;
  motionPrompt: string;
  tokens: number;
  imageUrl: string;
  cast: Array<{ name: string; visualDescriptor: string | null }>;
  castWithPhotos: Array<{
    name: string;
    imageUrl: string;
    visualDescriptor: string | null;
  }>;
}

interface GeminiPayloadPartDebug {
  kind: "text" | "inlineData";
  text?: string;
  mimeType?: string;
  base64Length?: number;
}

interface GeminiPayloadDebug {
  model: string;
  systemInstruction: string;
  config: {
    temperature: number;
    responseMimeType: "application/json";
    responseSchema: {
      type: Type.OBJECT;
      required: ["adaptedPrompt"];
      properties: {
        adaptedPrompt: { type: Type.STRING };
      };
    };
  };
  parts: GeminiPayloadPartDebug[];
}

interface AdaptGrokPromptWithImagesResult {
  adaptedPrompt: string;
  geminiPayloadDebug: GeminiPayloadDebug;
}

async function buildGrokPromptPreviewSource(
  parsedInput: GrokPromptPreviewInput,
  opts: { withoutApi?: boolean } = {}
): Promise<GrokPromptPreviewSource> {
  const supabase = await createSupabaseClient();
  const { data: row, error } = await supabase
    .from("scenes")
    // biome-ignore lint/suspicious/noExplicitAny: cols pending sync
    .select(
      "id, title, series_id, episode_id, start_image_url, series:series(style)" as any
    )
    .eq("id", parsedInput.sceneId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!row) throw new Error("Scène introuvable.");
  // biome-ignore lint/suspicious/noExplicitAny: untyped row
  const scene = row as any;
  if ((scene.series_id as string) !== parsedInput.projectId) {
    throw new Error("Le projectId ne correspond pas à cette scène.");
  }

  const { data: charsRows } = await supabase
    .from("characters")
    // biome-ignore lint/suspicious/noExplicitAny: image_url + visual_descriptor
    .select("id, name, description, image_url, visual_descriptor" as any)
    .eq("series_id", scene.series_id);
  // biome-ignore lint/suspicious/noExplicitAny: untyped rows
  const characters = ((charsRows ?? []) as any[]).map((c) => ({
    id: c.id,
    name: c.name,
    description: c.description ?? "",
    imageUrl: c.image_url ?? null,
    visualDescriptor: c.visual_descriptor ?? null,
  }));

  const styleId: string = scene.series?.style ?? "natural";
  const omni = compileSceneToOmni({
    action: parsedInput.action ?? "",
    actionPlan: parsedInput.actionPlan ?? "",
    dialogue: parsedInput.dialogue ?? "",
    characters,
    style: stylePresetById(styleId) ?? null,
  });

  const dialogueRawFr = (parsedInput.dialogue ?? "").trim();
  const omniPromptForVideoFr = denormalizeOmniForVideo(omni.prompt, omni.slots);
  const visualPromptFr = stripMarkdownSections(omniPromptForVideoFr, [
    "Dialogue",
  ]);

  let omniPromptForVideo = visualPromptFr;
  if (!opts.withoutApi) {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) throw new Error("GEMINI_API_KEY manquant.");
    const translator = new GoogleGenAI({ apiKey });
    const descriptorsToTranslate = characters
      .filter((c) => c.visualDescriptor)
      .map((c) => c.visualDescriptor as string);
    omniPromptForVideo = await translateToEnglish(translator, visualPromptFr);

    const translationCache = new Map<string, string>();
    const translatedDescriptors = await Promise.all(
      descriptorsToTranslate.map(async (d) => {
        if (translationCache.has(d)) return translationCache.get(d)!;
        const t = await translateToEnglish(translator, d);
        translationCache.set(d, t);
        return t;
      })
    );
    let descriptorIdx = 0;
    for (const char of characters) {
      if (char.visualDescriptor) {
        char.visualDescriptor =
          translatedDescriptors[descriptorIdx++] || char.visualDescriptor;
      }
    }
  }

  const dialogueForPrompt = dialogueRawFr;

  const castLegend = (omni.slots ?? [])
    .filter((s) => s.kind === "element")
    .map((s) => {
      const char = characters.find((c) => c.id === s.refId);
      if (!char) return null;
      const descriptor = (char.visualDescriptor ?? "").trim();
      return descriptor ? `${char.name} = ${descriptor}` : `${char.name}`;
    })
    .filter((line): line is string => Boolean(line));

  const motionParts: string[] = [omniPromptForVideo];

  if (castLegend.length > 0) {
    motionParts.push("", "## Cast legend", ...castLegend);
  }

  const castNames = (omni.slots ?? [])
    .filter((s) => s.kind === "element")
    .map((s) => s.label);

  if (castNames.length > 0) {
    motionParts.push(
      "",
      `Cast lock: the people in this video are ONLY ${castNames.join(
        ", "
      )} — exactly the subjects already visible in the input image. Do NOT introduce new persons (no waiters, no passersby, no bystanders, no doormen, no strangers). Same identities throughout the clip — keep their faces, hair and outfits identical to the input frame from start to finish.`
    );
  }

  if (dialogueForPrompt) {
    motionParts.push(
      "",
      "## Dialogue",
      dialogueForPrompt,
      "",
      "Audio direction: clear French dialogue, one speaker at a time, no overlap. Lip-sync only the active speaker. Minimal ambient under voices."
    );
  } else {
    motionParts.push("", "Audio: ambient soundscape matching the scene mood.");
  }
  motionParts.push(
    "",
    "Camera rule: avoid a static locked-off shot unless the camera plan explicitly asks for fixed framing. Prefer subtle cinematic motion (micro push-in, gentle pan, or motivated reframing)."
  );

  const motionPrompt = motionParts.join("\n");
  const tokens = estimateTokenCount(motionPrompt);
  const castWithPhotos = (omni.slots ?? [])
    .filter((s) => s.kind === "element")
    .map((s) => characters.find((c) => c.id === s.refId))
    .filter(
      (c): c is (typeof characters)[number] => Boolean(c && c.imageUrl)
    )
    .map((c) => ({
      name: c.name,
      imageUrl: c.imageUrl as string,
      visualDescriptor: c.visualDescriptor ?? null,
    }));

  const cast = castWithPhotos.map((c) => ({
    name: c.name,
    visualDescriptor: c.visualDescriptor ?? null,
  }));

  const startImageUrl = (parsedInput.startImageUrl ?? "").trim();
  const imageUrl = startImageUrl || (scene.start_image_url as string | null);
  if (!imageUrl) {
    throw new Error(
      "Aucune image de départ. Sélectionne une image de départ avant d'exporter le prompt Grok."
    );
  }

  const sceneSlug = sanitizeFilePart(
    (scene.title as string) || `scene_${parsedInput.sceneId.slice(0, 8)}`
  );

  return {
    sceneSlug,
    motionPrompt,
    tokens,
    imageUrl,
    cast,
    castWithPhotos,
  };
}

function buildGrokImageAdaptSystemInstruction(): string {
  return [
    "You are a prompt optimizer for xAI Grok Imagine video generation.",
    "",
    "TASK",
    "- Rewrite the prompt so it reflects the CURRENT scene image (outfits, pose, framing, blocking).",
    "- Use character face images only for identity consistency (face/hair recognition), not for current outfit.",
    "",
    "RULES",
    "- Keep character names exactly as provided in the prompt.",
    "- Keep every section in English, EXCEPT spoken dialogue lines that must stay in French.",
    "- Keep a single Dialogue section (never duplicate dialogue).",
    "- Keep the cast lock intent: no new characters.",
    "- Avoid static camera unless the camera plan explicitly asks for fixed framing.",
    "- Output only valid JSON.",
    "",
    "OUTPUT JSON",
    '{ "adaptedPrompt": "..." }',
  ].join("\n");
}

async function adaptGrokPromptWithImages(
  source: GrokPromptPreviewSource
): Promise<AdaptGrokPromptWithImagesResult> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("GEMINI_API_KEY manquant.");
  const ai = new GoogleGenAI({ apiKey });

  const mainInline = await urlToInlineData(source.imageUrl);
  if (!mainInline) {
    throw new Error("Image de départ illisible — adaptation Grok impossible.");
  }

  const castImages: Array<{
    name: string;
    visualDescriptor: string | null;
    inlineData: { mimeType: string; data: string };
  }> = [];
  for (const cast of source.castWithPhotos.slice(0, 8)) {
    const inlineData = await urlToInlineData(cast.imageUrl);
    if (!inlineData) continue;
    castImages.push({
      name: cast.name,
      visualDescriptor: cast.visualDescriptor ?? null,
      inlineData,
    });
  }

  const systemInstruction = buildGrokImageAdaptSystemInstruction();

  const parts: Array<
    { text: string } | { inlineData: { mimeType: string; data: string } }
  > = [
    { text: "Main scene reference image (highest priority for current outfit)." },
    { inlineData: mainInline },
  ];

  for (const cast of castImages) {
    const descriptorSuffix = cast.visualDescriptor
      ? ` | descriptor: ${cast.visualDescriptor}`
      : "";
    parts.push({
      text: `Character reference image: ${cast.name}${descriptorSuffix}`,
    });
    parts.push({ inlineData: cast.inlineData });
  }

  parts.push({
    text: [
      "Current prompt to adapt:",
      "",
      source.motionPrompt,
      "",
      "Return only the JSON object.",
    ].join("\n"),
  });

  const responseSchema = {
    type: Type.OBJECT,
    required: ["adaptedPrompt"] as ["adaptedPrompt"],
    properties: {
      adaptedPrompt: { type: Type.STRING },
    },
  };
  const config = {
    systemInstruction,
    temperature: 0.2,
    responseMimeType: "application/json" as const,
    responseSchema,
  };
  const geminiPayloadDebug: GeminiPayloadDebug = {
    model: MODEL_REASONING,
    systemInstruction,
    config,
    parts: parts.map((part) => {
      if ("text" in part) {
        return {
          kind: "text",
          text: part.text,
        };
      }
      return {
        kind: "inlineData",
        mimeType: part.inlineData.mimeType,
        base64Length: part.inlineData.data.length,
      };
    }),
  };

  let response;
  try {
    response = await ai.models.generateContent({
      model: MODEL_REASONING,
      contents: [{ role: "user", parts }],
      config,
    });
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : "erreur Gemini";
    throw new Error(
      `${errorMessage}\n\n[GEMINI_PAYLOAD_DEBUG]\n${JSON.stringify(
        geminiPayloadDebug,
        null,
        2
      )}`
    );
  }

  const text = response.text;
  if (!text) throw new Error("Réponse vide pendant l'adaptation Grok.");
  const parsed = JSON.parse(text) as { adaptedPrompt?: string };
  const adaptedPrompt = parsed.adaptedPrompt?.trim();
  if (!adaptedPrompt) {
    throw new Error("Le modèle n'a pas retourné de prompt adapté.");
  }
  return { adaptedPrompt, geminiPayloadDebug };
}

/**
 * Build a Grok payload preview from the current scene editor inputs
 * WITHOUT launching a provider job.
 *
 * This lets users export exactly what would be sent to xAI using the live
 * values in the UI (action / camera plan / dialogue).
 */
export const exportSceneGrokPromptPreviewAction = authActionClient
  .schema(grokPromptPreviewInputSchema)
  .action(async ({ parsedInput }) => {
    const source = await buildGrokPromptPreviewSource(parsedInput);
    const model = process.env.GROK_IMAGINE_MODEL ?? "grok-imagine-video";
    const preview = buildGrokPayloadPreview({
      model,
      imageUrl: source.imageUrl,
      motionPrompt: source.motionPrompt,
      aspectRatio: parsedInput.aspectRatio,
      cast: source.cast,
    });

    return {
      filename: `${source.sceneSlug}_grok-prompt.txt`,
      content: preview.substitutedPrompt,
      tokens: source.tokens,
      castCount: source.cast.length,
    };
  });

export const exportSceneGrokPromptImageAdaptedPreviewAction = authActionClient
  .schema(grokPromptPreviewInputSchema)
  .action(async ({ parsedInput }) => {
    const source = await buildGrokPromptPreviewSource(parsedInput);
    const adapted = await adaptGrokPromptWithImages(source);
    const model = process.env.GROK_IMAGINE_MODEL ?? "grok-imagine-video";
    const preview = buildGrokPayloadPreview({
      model,
      imageUrl: source.imageUrl,
      motionPrompt: adapted.adaptedPrompt,
      aspectRatio: parsedInput.aspectRatio,
      cast: source.cast,
    });

    return {
      filename: `${source.sceneSlug}_grok-prompt-adapted.txt`,
      content: preview.substitutedPrompt,
      tokens: estimateTokenCount(adapted.adaptedPrompt),
      castCount: source.cast.length,
      adaptedWithImages: true,
      characterImageCount: source.castWithPhotos.length,
      geminiPayloadDebug: adapted.geminiPayloadDebug,
    };
  });

export const exportSceneGrokImageAdaptationInputDraftAction = authActionClient
  .schema(grokPromptPreviewInputSchema)
  .action(async ({ parsedInput }) => {
    const source = await buildGrokPromptPreviewSource(parsedInput, {
      withoutApi: true,
    });
    const systemInstruction = buildGrokImageAdaptSystemInstruction();
    const parts: string[] = [
      "Main scene reference image (highest priority for current outfit).",
      `IMAGE_URL: ${source.imageUrl}`,
    ];
    for (const cast of source.castWithPhotos.slice(0, 8)) {
      const descriptorSuffix = cast.visualDescriptor
        ? ` | descriptor: ${cast.visualDescriptor}`
        : "";
      parts.push(
        `Character reference image: ${cast.name}${descriptorSuffix}`,
        `IMAGE_URL: ${cast.imageUrl}`
      );
    }
    parts.push(
      [
        "Current prompt to adapt:",
        "",
        source.motionPrompt,
        "",
        "Return only the JSON object.",
      ].join("\n")
    );
    return {
      filename: `${source.sceneSlug}_grok-adaptation-input-no-api.txt`,
      content: source.motionPrompt,
      geminiDraftPayload: {
        model: MODEL_REASONING,
        systemInstruction,
        parts,
      },
    };
  });

export const pollSceneVideoAction = authActionClient
  .schema(z.object({ sceneId: z.string().uuid() }))
  .action(async ({ parsedInput }) => {
    const supabase = await createSupabaseClient();
    const { data, error } = await supabase
      .from("scenes")
      // biome-ignore lint/suspicious/noExplicitAny: video cols
      .select(
        "video_provider, video_job_id, video_status, video_url, video_error, series_id, video_duration_seconds" as any
      )
      .eq("id", parsedInput.sceneId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    // biome-ignore lint/suspicious/noExplicitAny: untyped row
    const r = data as any;
    if (!r) throw new Error("Scène introuvable.");

    // Already settled — no provider call needed.
    if (
      r.video_status === "ready" ||
      r.video_status === "error" ||
      r.video_status === "idle"
    ) {
      return {
        provider: r.video_provider ?? "unknown",
        status: r.video_status as SceneVideoStatus,
        videoUrl: r.video_url ?? undefined,
        jobId: r.video_job_id ?? undefined,
        error: r.video_error ?? undefined,
      };
    }

    const provider = getVideoProvider(
      r.video_provider as VideoProviderId | undefined
    );
    if (!provider.getStatus) {
      return {
        provider: provider.id,
        status: r.video_status as SceneVideoStatus,
        videoUrl: r.video_url ?? undefined,
        jobId: r.video_job_id ?? undefined,
        error: r.video_error ?? undefined,
      };
    }

    let result;
    try {
      if (!r.video_job_id) throw new Error("Aucun job_id à interroger.");
      result = await provider.getStatus(r.video_job_id);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Polling échoué";
      await updateSceneVideo(supabase, parsedInput.sceneId, {
        video_status: "error",
        video_error: msg,
      });
      throw new Error(msg);
    }

    await updateSceneVideo(supabase, parsedInput.sceneId, {
      video_status: result.status,
      video_url: result.videoUrl ?? null,
      video_error: result.error ?? null,
    });

<<<<<<< HEAD
    // NOTE: the catalog entry in `scene_video_generations` is owned by
    // the Inngest worker (`generate-scene-video.ts`), which inserts a
    // row once the provider returns ready. Doing it here too would
    // double-insert on the race where the UI polls just before the
    // worker finishes.
=======
    if (result.status === "ready" && result.videoUrl) {
      const durRaw = r.video_duration_seconds;
      const dur =
        durRaw === null || durRaw === undefined ? null : Number(durRaw);
      await recordSceneVideoGeneration(supabase, {
        sceneId: parsedInput.sceneId,
        seriesId: r.series_id as string,
        videoUrl: result.videoUrl,
        videoProvider: r.video_provider ?? null,
        videoJobId: r.video_job_id ?? null,
        durationSeconds: Number.isFinite(dur as number)
          ? (dur as number)
          : null,
      });
    }
>>>>>>> 7db9430 (Améliore le pipeline de génération de scènes : export scene)

    return result;
  });

export const applySceneVideoGenerationAction = authActionClient
  .schema(
    z.object({
      generationId: z.string().uuid(),
      sceneId: z.string().uuid(),
      projectId: z.string().uuid(),
    })
  )
  .action(async ({ parsedInput }) => {
    const supabase = await createSupabaseClient();
    const { data: gen, error: gErr } = await supabase
      .from("scene_video_generations")
      .select(
        "id, scene_id, series_id, video_url, video_provider, video_job_id, duration_seconds"
      )
      .eq("id", parsedInput.generationId)
      .maybeSingle();
    if (gErr) throw new Error(gErr.message);
    if (!gen) throw new Error("Génération introuvable.");
    if (gen.scene_id !== parsedInput.sceneId) {
      throw new Error("Cette vidéo n'appartient pas à cette scène.");
    }
    if (gen.series_id !== parsedInput.projectId) {
      throw new Error("Projet incorrect.");
    }

    const ds = gen.duration_seconds;
    await updateSceneVideo(supabase, parsedInput.sceneId, {
      video_status: "ready",
      video_url: gen.video_url,
      video_provider: gen.video_provider,
      video_job_id: gen.video_job_id,
      video_error: null,
      video_duration_seconds:
        ds === null || ds === undefined ? null : Number(ds),
    });
    revalidatePath(`/projects/${parsedInput.projectId}`);
    revalidatePath(
      `/projects/${parsedInput.projectId}/scenes/${parsedInput.sceneId}`
    );
    return { ok: true as const };
  });

export const deleteSceneVideoGenerationAction = authActionClient
  .schema(
    z.object({
      generationId: z.string().uuid(),
      projectId: z.string().uuid(),
    })
  )
  .action(async ({ parsedInput }) => {
    const supabase = await createSupabaseClient();
    const { data: gen, error: gErr } = await supabase
      .from("scene_video_generations")
      .select("id, series_id, scene_id")
      .eq("id", parsedInput.generationId)
      .maybeSingle();
    if (gErr) throw new Error(gErr.message);
    if (!gen) throw new Error("Génération introuvable.");
    if (gen.series_id !== parsedInput.projectId) {
      throw new Error("Projet incorrect.");
    }
    const { error } = await supabase
      .from("scene_video_generations")
      .delete()
      .eq("id", parsedInput.generationId);
    if (error) throw new Error(error.message);
    revalidatePath(`/projects/${parsedInput.projectId}`);
    revalidatePath(`/projects/${parsedInput.projectId}/scenes/${gen.scene_id}`);
    return { ok: true as const };
  });

async function recordSceneVideoGeneration(
  supabase: Awaited<ReturnType<typeof createSupabaseClient>>,
  input: {
    sceneId: string;
    seriesId: string;
    videoUrl: string;
    videoProvider: string | null;
    videoJobId: string | null;
    durationSeconds: number | null;
  }
): Promise<void> {
  const { error } = await supabase.from("scene_video_generations").insert({
    scene_id: input.sceneId,
    series_id: input.seriesId,
    video_url: input.videoUrl,
    video_provider: input.videoProvider,
    video_job_id: input.videoJobId,
    duration_seconds: input.durationSeconds,
  });
  if (error) {
    throw new Error(`scene_video_generations insert: ${error.message}`);
  }
}

async function updateSceneVideo(
  supabase: Awaited<ReturnType<typeof createSupabaseClient>>,
  sceneId: string,
  // biome-ignore lint/suspicious/noExplicitAny: column types
  patch: Record<string, any>
): Promise<void> {
  const { error } = await supabase
    .from("scenes")
    // biome-ignore lint/suspicious/noExplicitAny: column types
    .update(patch as any)
    .eq("id", sceneId);
  if (error) throw new Error(`scenes video update: ${error.message}`);
}

// ---------------------------------------------------------------------------
// Generate dialogue — drafts spoken lines from action + cast + style.
// ---------------------------------------------------------------------------

export const generateDialogueAction = authActionClient
  .schema(
    z.object({
      action: z.string().min(1),
      characters: z.array(
        z.object({ name: z.string(), description: z.string().default("") })
      ),
      styleId: z.string(),
      sceneTitle: z.string().optional(),
    })
  )
  .action(async ({ parsedInput, ctx }) => {
    const style = stylePresetById(parsedInput.styleId);

    const cast = parsedInput.characters
      .map((c) =>
        c.description.trim()
          ? `  • ${c.name} — ${c.description}`
          : `  • ${c.name}`
      )
      .join("\n");

    const systemInstruction = [
      "Tu es scénariste pour des mini-séries TikTok verticales (9:16).",
      "Tu reçois l'action visuelle d'une scène + le cast + un style. Tu écris UNIQUEMENT les dialogues.",
      "",
      "=== Règle de fidélité ===",
      "  • Tu colles à l'action fournie : les répliques accompagnent ce qui est décrit, sans ajouter d'événements.",
      "  • Tu utilises EXCLUSIVEMENT les personnages du cast ci-dessous. Si un personnage n'est pas listé, ne le fais pas parler.",
      "  • Tu ne décris pas l'action (pas de didascalies). Juste les répliques.",
      "  • Si un moment de l'action est silencieux, ne force pas de dialogue.",
      "",
      "Cast disponible :",
      cast || "  (aucun — réponds avec un dialogue vide)",
      "",
      style && style.id !== "natural"
        ? `Style à respecter dans le ton et le rythme :\n${style.prompt}`
        : "Pas de style imposé : ton naturel, conversationnel.",
      "",
      "=== Format ===",
      '  • Une réplique par ligne, format strict : "Nom — réplique" (avec un tiret cadratin —).',
      "  • Maximum 8 répliques au total, sauf si l'action est dense.",
      "  • Pas de balises, pas de numérotation, pas de description scénique.",
      "",
      'Retourne un objet JSON avec un seul champ "dialogue" contenant le bloc texte des répliques (lignes séparées par \\n).',
    ].join("\n");

    const userMessage = [
      parsedInput.sceneTitle
        ? `Titre de la scène : ${parsedInput.sceneTitle}`
        : "",
      "",
      "Action visuelle :",
      parsedInput.action,
    ]
      .filter(Boolean)
      .join("\n");

    try {
      const parsed = await generateJsonForUser<{ dialogue: string }>({
        userId: ctx.userId,
        feature: "generate_dialogue",
        request: {
          model: MODEL,
          systemInstruction,
          userMessage,
          temperature: 0.4,
          jsonSchema: {
            name: "GeneratedDialogue",
            schema: {
              type: "object",
              additionalProperties: false,
              required: ["dialogue"],
              properties: {
                dialogue: { type: "string" },
              },
            },
          },
        },
      });
      return parsed;
    } catch (err) {
      throw new Error(
        `Génération du dialogue échouée : ${
          err instanceof Error ? err.message : "erreur"
        }`
      );
    }
  });

// ---------------------------------------------------------------------------
// Sequence — "director mode": LLM picks shot type + framed subjects per beat.
// ---------------------------------------------------------------------------

const SHOT_TAG_IDS = [
  "TGP",
  "GP",
  "PR",
  "PM",
  "PA",
  "PL",
  "TPL",
  "2P",
  "OTS",
  "POV",
  "CP",
  "PG",
  "INC",
  "INS",
  "AER",
  "TRV",
] as const;

export const sequenceSceneAction = authActionClient
  .schema(
    z.object({
      action: z.string(),
      dialogue: z.string(),
      /** Project cast — names the LLM is allowed to put in `subjects`. */
      cast: z.array(z.string()).default([]),
    })
  )
  .action(async ({ parsedInput, ctx }) => {
    const systemInstruction = buildDirectorSystemInstruction(parsedInput.cast);
    const userMessage = [
      "Action :",
      parsedInput.action || "(vide)",
      "",
      "Dialogue :",
      parsedInput.dialogue || "(vide)",
      "",
      `Cast disponible : ${parsedInput.cast.join(", ") || "(aucun)"}`,
    ].join("\n");

    try {
      const parsed = await generateJsonForUser<{
        beats: Array<{
          action: string;
          dialogue: string;
          shotPlan: string;
          subjects: string[];
        }>;
      }>({
        userId: ctx.userId,
        feature: "sequence_scene",
        request: {
          model: MODEL,
          systemInstruction,
          userMessage,
          temperature: 0.2,
          jsonSchema: {
            name: "SceneSequence",
            schema: {
              type: "object",
              additionalProperties: false,
              required: ["beats"],
              properties: {
                beats: {
                  type: "array",
                  items: {
                    type: "object",
                    additionalProperties: false,
                    required: ["action", "dialogue", "shotPlan", "subjects"],
                    properties: {
                      action: { type: "string" },
                      dialogue: { type: "string" },
                      shotPlan: {
                        type: "string",
                        enum: [...SHOT_TAG_IDS],
                      },
                      subjects: {
                        type: "array",
                        items: { type: "string" },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      });
      return parsed;
    } catch (err) {
      throw new Error(
        `Séquencage échoué : ${err instanceof Error ? err.message : "erreur"}`
      );
    }
  });

function buildDirectorSystemInstruction(cast: string[]): string {
  return [
    "Tu es RÉALISATEUR / chef opérateur expérimenté.",
    "Tu reçois l'action et le dialogue d'une scène. Tu produis une SHOT LIST cinématographique : un découpage en plans, chacun avec son cadre choisi selon les conventions classiques du cinéma.",
    "",
    "=== Règles de réalisation à appliquer ===",
    "  • Début de scène : un plan large (PL ou TPL) pour situer le décor et les personnages.",
    "  • Personnage parle : alterner entre OTS (sur l'épaule de l'auditeur) et PR/GP (sur le speaker). Évite de garder le même cadre sur 2 répliques consécutives.",
    "  • Réaction émotionnelle, regard appuyé : GP (gros plan) ou TGP (très gros plan).",
    "  • Action physique (entrée, geste) : PM ou PL pour montrer le corps en mouvement.",
    "  • Détail à montrer (objet, main, regard) : INS (insert) ou TGP.",
    "  • Tension, déséquilibre : INC (plan incliné) ou CP (contre-plongée).",
    "  • Domination / vulnérabilité : CP pour dominant, PG pour vulnérable.",
    "  • POV : seulement quand on doit voir littéralement ce que voit le personnage.",
    "  • Variation : ne mets pas le même plan sur 3 beats d'affilée — on change de cadre pour garder le rythme.",
    "",
    "=== Règle de fidélité ===",
    "  • N'invente pas de répliques absentes. Reprends le dialogue mot pour mot.",
    "  • N'invente pas d'action absente. Reformule éventuellement, mais sans ajouter d'événement.",
    '  • Si une action n\'a pas de dialogue, mets dialogue: "".',
    "  • Garde l'ordre chronologique.",
    "",
    "=== Format de sortie ===",
    'Tu retournes un tableau "beats". Chaque beat = un plan filmé. Champs :',
    "  • action : ce que la caméra cadre à ce moment (1 phrase).",
    '  • dialogue : la réplique exacte prononcée pendant ce plan, ou "" si silence.',
    "  • shotPlan : un des codes suivants — TGP, GP, PR, PM, PA, PL, TPL, 2P, OTS, POV, CP, PG, INC, INS, AER, TRV.",
    `  • subjects : les noms des personnages dans le cadre, choisis UNIQUEMENT parmi ce cast : [${
      cast.join(", ") || "aucun"
    }]. Tableau vide si plan d\'insert d\'objet.`,
    "",
    "Vise 4 à 10 beats selon la densité de la scène. Réponds UNIQUEMENT avec le JSON.",
  ].join("\n");
}
