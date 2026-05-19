/**
 * Scene animation input pipeline — single source of truth for the
 * inputs we feed to a video provider (Kling, Grok, etc.) when animating
 * a scene.
 *
 * Used by:
 *   - the productive path (animateSceneAction → POST to provider API),
 *   - the export path (build a copy-paste-ready pack for the platform's
 *     web UI so the user can rerun the same generation without paying
 *     for the API).
 *
 * Both paths MUST consume identical inputs — that's the whole point.
 * Putting it here guarantees ISO output: the prompt the user copies into
 * Kling.ai is exactly the prompt our API call would have used.
 *
 * SOLID:
 *   - SRP: pure compilation, no I/O on credits/inngest/video status.
 *     The two callers add their side-effects around it.
 *   - DIP: takes already-fetched rows as input; lets the caller pick
 *     its Supabase client (cookie-bound action vs service-role worker
 *     vs export).
 */

import "server-only";

import { compileSceneToOmni } from "@/app/(app-pages)/projects/_domain/omni-compiler";
import { translateToEnglish } from "@/app/(app-pages)/projects/_domain/translate-to-english";
import { stylePresetById } from "@/app/(app-pages)/projects/_domain/style-presets";
import { denormalizeOmniForVideo } from "./reposition-compiler";

/** Catalog character row (subset needed by the pipeline). */
export type PipelineCharacter = {
  id: string;
  name: string;
  description: string;
  imageUrl: string | null;
  visualDescriptor: string | null;
  klingElementId?: string | null;
};

/** Scene row (subset needed). */
export type PipelineSceneRow = {
  action: string | null;
  action_plan: string | null;
  dialogue: string | null;
  start_image_url: string | null;
  end_image_url: string | null;
  video_language: string | null;
  series_id: string | null;
  opening_beat_seconds: number | null;
  closing_beat_seconds: number | null;
  series?: { style?: string | null } | null;
};

/** Capabilities the caller needs to expose so the pipeline can decide
 *  whether to denormalize Omni grammar or not. Matches the shape of the
 *  registry provider but stays decoupled. */
export type PipelineProviderHint = {
  id: string;
  supportsOmniGrammar: boolean;
};

export type SceneAnimatePipelineInput = {
  /** Owner of the scene — used to bill the gateway translation calls. */
  userId: string;
  scene: PipelineSceneRow;
  characters: PipelineCharacter[];
  provider: PipelineProviderHint;
  durationSeconds: number;
  aspectRatio: "9:16" | "16:9" | "1:1" | "4:3" | "3:4" | "3:2" | "2:3";
  resolution?: "480p" | "720p" | "1080p";
};

export type SceneAnimateReference = {
  url: string;
  label: string;
  kind: "character";
  visualDescriptor: string | null;
  libraryElementId?: string | null;
};

export type SceneAnimatePipelineOutput = {
  /** Final motion prompt in English (what we actually feed Kling/Grok). */
  motionPrompt: string;
  /** Same prompt before English translation — useful for debug and for
   *  exports targeting a French-speaking platform. */
  motionPromptFr: string;
  /** Raw omni prompt before denormalization / translation. */
  omniPromptRawFr: string;
  /** Omni prompt after denormalization (still FR), pre-translation. */
  omniPromptForVideoFr: string;
  /** English omni prompt that seeds motionPrompt. */
  omniPromptForVideoEn: string;
  /** Names of cast members detected in the scene, in slot order. */
  castNames: string[];
  /** Character references with translated descriptors, photo URLs and
   *  optional Kling library element ids. */
  references: SceneAnimateReference[];
  /** Resolved language ("fr" / "en") — drives the audio direction copy. */
  language: string;
  /** start_image_url straight off the scene row (the user's validated
   *  keyframe). */
  startImageUrl: string;
  /** end_image_url or undefined. */
  endImageUrl: string | undefined;
  /** Raw dialogue (FR, as the user wrote it in the scene). Empty when
   *  the scene has no spoken lines. */
  dialogueFr: string;
  /** Dialogue after EN translation (only when `language === 'en'` —
   *  otherwise identical to dialogueFr). */
  dialogueEn: string;
  /** Speaker / window timeline rendered for the video provider. May be
   *  empty when there is no dialogue or no parseable speaker. */
  dialogueTimeline: string;
};

/**
 * Build the motion prompt + collect references for a scene animation.
 *
 * Pure-ish — does call Gemini for translation, but no DB / no credits /
 * no video status updates. Two side-effects only: env read
 * (GEMINI_API_KEY) and network (translation). Translation failures fall
 * back to the FR source — never throws.
 */
export async function buildSceneAnimateInputs(
  input: SceneAnimatePipelineInput,
): Promise<SceneAnimatePipelineOutput> {
  const { userId, scene, characters, provider } = input;

  if (!scene.start_image_url) {
    throw new Error(
      "Aucune image de départ sélectionnée. Génère et sélectionne une variante en Phase 1 avant d'animer ou d'exporter.",
    );
  }

  const language = scene.video_language ?? "en";
  const styleId: string = scene.series?.style ?? "natural";

  // 1. Omni compile — resolves @mentions to <<<element_N>>>.
  const omni = compileSceneToOmni({
    action: scene.action ?? "",
    actionPlan: scene.action_plan ?? "",
    dialogue: scene.dialogue ?? "",
    characters,
    style: stylePresetById(styleId) ?? null,
  });

  // 2. Denormalize for providers that don't speak Omni grammar.
  const omniPromptForVideoFr = provider.supportsOmniGrammar
    ? omni.prompt
    : denormalizeOmniForVideo(omni.prompt, omni.slots);

  // 3. Translate omni prompt + dialogue + visual descriptors to EN.
  const dialogueRawFr = (scene.dialogue ?? "").trim();
  const [omniPromptForVideoEn, dialogueEn] = await Promise.all([
    translateToEnglish(userId, omniPromptForVideoFr).catch((e) => {
      console.warn("[scene-animate-pipeline] translation failed (omni):", e);
      return omniPromptForVideoFr;
    }),
    dialogueRawFr && language === "en"
      ? translateToEnglish(userId, dialogueRawFr).catch((e) => {
          console.warn("[scene-animate-pipeline] translation failed (dialogue):", e);
          return dialogueRawFr;
        })
      : Promise.resolve(dialogueRawFr),
  ]);

  // 3b. Translate visual descriptors once each, with a tiny cache.
  const cache = new Map<string, string>();
  const translated = await Promise.all(
    characters
      .filter((c) => c.visualDescriptor)
      .map(async (c) => {
        const src = c.visualDescriptor as string;
        if (cache.has(src)) return cache.get(src)!;
        try {
          const t = await translateToEnglish(userId, src);
          cache.set(src, t);
          return t;
        } catch (e) {
          console.warn("[scene-animate-pipeline] translation failed (descriptor):", e);
          return src;
        }
      }),
  );
  const charsTranslated = characters.map((c) => ({ ...c }));
  let idx = 0;
  for (const c of charsTranslated) {
    if (c.visualDescriptor) {
      c.visualDescriptor = translated[idx++] || c.visualDescriptor;
    }
  }

  // 4. Cast lock — derived from element slots so the model doesn't
  //    invent strangers in public settings.
  const castNames = (omni.slots ?? [])
    .filter((s) => s.kind === "element")
    .map((s) => s.label);

  // 5. Dialogue timeline + audio direction (assemble motion prompt).
  const { buildDialogueTimeline, renderTimelinePrompt } = await import(
    "@/app/(app-pages)/projects/_domain/dialogue-timeline"
  );
  const openingBeat = Number(scene.opening_beat_seconds ?? 0) || 0;
  const closingBeat = Number(scene.closing_beat_seconds ?? 0) || 0;

  const motionParts: string[] = [omniPromptForVideoEn];

  if (castNames.length > 0) {
    motionParts.push(
      "",
      `Cast lock: the people in this video are ONLY ${castNames.join(", ")} — exactly the subjects already visible in the input image. Do NOT introduce new persons (no waiters, no passersby, no bystanders, no doormen, no strangers). Same identities throughout the clip — keep their faces, hair and outfits identical to the input frame from start to finish.`,
    );
  }

  // Captured for the export pipeline output below — the timeline string
  // is the same one we embed in motionPrompt, surfaced separately so
  // adapters can choose to expose it as its own copy block.
  let dialogueTimelineRendered = "";

  if (dialogueEn) {
    const timeline = buildDialogueTimeline(dialogueEn, input.durationSeconds, {
      openingBeatSeconds: openingBeat,
      closingBeatSeconds: closingBeat,
    });
    if (timeline) {
      dialogueTimelineRendered = renderTimelinePrompt(timeline);
      motionParts.push("", dialogueTimelineRendered);
      motionParts.push(
        "",
        `Audio direction: clear ${language === "fr" ? "French" : "English"} dialogue, lip-synced to the speaker active in the current window. Strict turn-taking — each line lands inside its assigned window, never two voices at once. Silent beats are TRUE silence (no music sting, no foley spike) — the frame holds and characters breathe. Minimal ambient between turns.`,
      );
    } else {
      motionParts.push(
        "",
        "Audio: ambient soundscape matching the scene mood.",
      );
    }
  } else if (openingBeat > 0 || closingBeat > 0) {
    motionParts.push(
      "",
      `Pacing: hold ${openingBeat}s of silence at the start and ${closingBeat}s of silence at the end. Ambient soundscape only, no speech.`,
    );
  } else {
    motionParts.push("", "Audio: ambient soundscape matching the scene mood.");
  }

  const motionPrompt = motionParts.join("\n");
  // FR version assembled symmetrically for exports / debug.
  const motionPartsFr: string[] = [omniPromptForVideoFr];
  if (castNames.length > 0) {
    motionPartsFr.push(
      "",
      `Verrou casting : les personnes dans cette vidéo sont UNIQUEMENT ${castNames.join(", ")} — exactement les sujets déjà visibles dans l'image d'entrée. N'introduis PAS de nouvelles personnes (pas de serveurs, passants, badauds, portiers, étrangers). Mêmes identités tout au long du plan — garde leurs visages, cheveux et tenues identiques à l'image d'entrée du début à la fin.`,
    );
  }
  const motionPromptFr = motionPartsFr.join("\n");

  // 6. Build references list (character photos + translated descriptors).
  const references: SceneAnimateReference[] = (omni.slots ?? [])
    .filter((s) => s.kind === "element")
    .map((s) => charsTranslated.find((c) => c.id === s.refId))
    .filter((c): c is PipelineCharacter => Boolean(c && c.imageUrl))
    .map((c) => ({
      url: c.imageUrl as string,
      label: c.name,
      kind: "character" as const,
      visualDescriptor: c.visualDescriptor ?? null,
      libraryElementId: c.klingElementId ?? null,
    }));

  return {
    motionPrompt,
    motionPromptFr,
    omniPromptRawFr: omni.prompt,
    omniPromptForVideoFr,
    omniPromptForVideoEn,
    castNames,
    references,
    language,
    startImageUrl: scene.start_image_url,
    endImageUrl: scene.end_image_url ?? undefined,
    dialogueFr: dialogueRawFr,
    dialogueEn,
    dialogueTimeline: dialogueTimelineRendered,
  };
}
