/**
 * Nano Banana Pro (gemini-3-pro-image-preview) — scene keyframe provider.
 *
 * Server-only. Reads GEMINI_API_KEY from the env. The reference photos are
 * fed multimodally so the generated image preserves the identity of each
 * character / location across scenes.
 *
 * This adapter is intentionally dumb: it does NOT build prompts. The caller
 * (scenes.ts) runs the Nano Banana renderer on the CompiledScene IR and
 * passes the final prompt + ordered references here. The provider's only
 * job is SDK plumbing — auth, multimodal payload assembly, logging, error
 * surface. All prompt logic lives in scene-image-renderers/nano-banana.ts.
 */

import 'server-only';

import { GoogleGenAI } from '@google/genai';
<<<<<<< HEAD
import { logger } from '@/lib/logging/logger';
=======
import { logImageGeneration } from '../image-generation-logger';
>>>>>>> 7db9430 (Améliore le pipeline de génération de scènes : export scene)
import type {
  SceneImageGenerator,
  SceneKeyframeInput,
  SceneKeyframeOutput,
  SceneKeyframeReference,
} from '../scene-image-generator';
import { logSceneImageGeneration } from './nano-banana-generation-logger';

const MODEL = 'gemini-3-pro-image-preview';

/** Scoping for log entries — wire `userId`/`sceneId` at construction. */
export type NanoBananaSceneOptions = {
  userId?: string | null;
  sceneId?: string | null;
  seriesId?: string | null;
  /** Free-form "start" / "end" tag (which frame this call is for). */
  frame?: 'start' | 'end' | null;
  /** Correlation id minted by the calling action. */
  traceId?: string | null;
};

export class NanoBananaSceneImageGenerator implements SceneImageGenerator {
  readonly id = 'nano-banana-pro';
  readonly label = 'Nano Banana Pro';

  constructor(private readonly options: NanoBananaSceneOptions = {}) {}

  async generate(input: SceneKeyframeInput): Promise<SceneKeyframeOutput> {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      throw new Error(
        'GEMINI_API_KEY manquant — impossible de générer l\'image-clé.',
      );
    }
    const ai = new GoogleGenAI({ apiKey });

    // Audit envelope. We log "started" up-front so even a HUNG call leaves
    // a trail — without this you can't tell pending vs. lost.
    const startedAt = Date.now();
    const logCtx = {
      source: 'provider' as const,
      provider: 'gemini',
      model: MODEL,
      user_id: this.options.userId ?? null,
      scene_id: this.options.sceneId ?? null,
      series_id: this.options.seriesId ?? null,
      trace_id: this.options.traceId ?? null,
    };
    const sumPromptChars = input.prompt.length + (input.hint?.length ?? 0);
    logger.info({
      ...logCtx,
      event: 'provider.nano_banana.start',
      status: 'started',
      metadata: {
        frame: this.options.frame ?? null,
        reference_count: input.references.length,
        prompt_chars: sumPromptChars,
        aspect_ratio: input.aspectRatio ?? '9:16',
      },
    });

    // input.prompt is already the final, fully-formed prompt produced by the
    // Nano Banana renderer. We do not wrap it further — doing so is what
    // broke the references→prompt alignment in commit 92ca1e9.
    const parts: Array<
      | { text: string }
      | { inlineData: { mimeType: string; data: string } }
    > = [{ text: input.prompt }];

    const refLogs: Array<{
      label: string;
      kind?: string;
      imageUrl: string;
      attached: boolean;
      imageSlot?: number;
    }> = [];
    let refsAttached = 0;
    let imageSlot = 1;
    for (const ref of input.references) {
      const inline = await toInlineData(ref.imageUrl);
      const attached = Boolean(inline);
      if (attached) {
        parts.push({ inlineData: inline! });
        refsAttached++;
        refLogs.push({
          label: ref.label,
          kind: ref.kind,
          imageUrl: ref.imageUrl,
          attached: true,
          imageSlot,
        });
        imageSlot++;
      } else {
        refLogs.push({
          label: ref.label,
          kind: ref.kind,
          imageUrl: ref.imageUrl,
          attached: false,
        });
      }
    }

    const partsSummary = parts.map((p) =>
      'text' in p
        ? `text(${p.text.length} chars)`
        : `image(${p.inlineData.mimeType})`,
    );

    let response;
    try {
      response = await ai.models.generateContent({
        model: MODEL,
        contents: [{ role: 'user', parts }],
      });
    } catch (err) {
      // Surface the actual cause — "fetch failed" alone is useless to debug.
      // biome-ignore lint/suspicious/noExplicitAny: SDK error is loosely typed
      const e = err as any;
      const cause = e?.cause?.message ?? e?.cause?.code ?? e?.cause;
      const status = e?.status ?? e?.response?.status;
      const msg = e?.message ?? 'erreur inconnue';
      logger.error({
        ...logCtx,
        event: 'provider.nano_banana.error',
        status: msg.toLowerCase().includes('timeout') ? 'timeout' : 'error',
        duration_ms: Date.now() - startedAt,
        error_message: msg,
        metadata: {
          frame: this.options.frame ?? null,
          http_status: status ?? null,
          cause: typeof cause === 'string' ? cause : cause ? JSON.stringify(cause) : null,
          parts_summary: parts.map((p) =>
            'text' in p ? `text(${p.text.length}c)` : `image(${p.inlineData.mimeType})`,
          ),
        },
      });
      void logSceneImageGeneration({
        sceneId: this.options.sceneId ?? null,
        seriesId: this.options.seriesId ?? null,
        userId: this.options.userId ?? null,
        traceId: this.options.traceId ?? null,
        frame: this.options.frame ?? null,
        provider: this.id,
        model: MODEL,
<<<<<<< HEAD
        input,
        error: {
          message: msg,
          cause: typeof cause === 'string' ? cause : cause ? JSON.stringify(cause) : null,
          httpStatus: typeof status === 'number' ? status : null,
        },
        durationMs: Date.now() - startedAt,
=======
        message: msg,
        status,
        cause,
        partsSummary,
      });
      await logImageGeneration({
        auditContext: input.auditContext,
        provider: this.id,
        model: MODEL,
        modelPrompt: userPrompt,
        refs: refLogs.map((r) => ({
          label: r.label,
          kind: r.kind,
          imageUrl: r.imageUrl,
          attached: r.attached,
          imageSlot: r.imageSlot,
        })),
        refsRequested: input.references.length,
        refsAttached,
        partsSummary,
        aspectRatio: aspect,
        success: false,
        error: `${msg}${status ? ` [HTTP ${status}]` : ''}`,
>>>>>>> 7db9430 (Améliore le pipeline de génération de scènes : export scene)
      });
      throw new Error(
        `Nano Banana (${MODEL}) — ${msg}${cause ? ` [${typeof cause === 'string' ? cause : JSON.stringify(cause)}]` : ''}${status ? ` [HTTP ${status}]` : ''}`,
      );
    }

    logger.info({
      ...logCtx,
      event: 'provider.nano_banana.ok',
      status: 'ok',
      duration_ms: Date.now() - startedAt,
      metadata: {
        frame: this.options.frame ?? null,
        // biome-ignore lint/suspicious/noExplicitAny: SDK candidate is loosely typed
        finish_reason: (response.candidates?.[0] as any)?.finishReason ?? null,
      },
    });

    // Walk the candidates → parts → first inline_data we find = the image.
    const candidate = response.candidates?.[0];
    const candidateParts = candidate?.content?.parts ?? [];
    for (const part of candidateParts) {
      // biome-ignore lint/suspicious/noExplicitAny: SDK exposes inlineData via two casings depending on version
      const p = part as any;
      const inline = p.inlineData ?? p.inline_data;
      if (inline?.data) {
        const mime: string = inline.mimeType ?? inline.mime_type ?? 'image/png';
        const dataUrl = `data:${mime};base64,${inline.data}`;
<<<<<<< HEAD
        const output: SceneKeyframeOutput = {
=======
        const finishReason =
          typeof candidate?.finishReason === 'string'
            ? candidate.finishReason
            : undefined;
        await logImageGeneration({
          auditContext: input.auditContext,
          provider: this.id,
          model: MODEL,
          modelPrompt: userPrompt,
          refs: refLogs.map((r) => ({
            label: r.label,
            kind: r.kind,
            imageUrl: r.imageUrl,
            attached: r.attached,
            imageSlot: r.imageSlot,
          })),
          refsRequested: input.references.length,
          refsAttached,
          partsSummary,
          aspectRatio: aspect,
          success: true,
          finishReason,
          outputImageUrl: dataUrl,
        });
        return {
>>>>>>> 7db9430 (Améliore le pipeline de génération de scènes : export scene)
          imageUrl: dataUrl,
          provider: this.id,
          notes: finishReason ? `finishReason=${finishReason}` : undefined,
        };
        void logSceneImageGeneration({
          sceneId: this.options.sceneId ?? null,
          seriesId: this.options.seriesId ?? null,
          userId: this.options.userId ?? null,
          traceId: this.options.traceId ?? null,
          frame: this.options.frame ?? null,
          provider: this.id,
          model: MODEL,
          input,
          result: output,
          durationMs: Date.now() - startedAt,
        });
        return output;
      }
    }

    // No image returned: surface what the model said for debugging.
    const text = response.text ?? '';
<<<<<<< HEAD
    const noImageMsg = `Nano Banana n'a pas retourné d'image. ${text ? `Modèle : ${text.slice(0, 200)}` : ''}`;
    void logSceneImageGeneration({
      sceneId: this.options.sceneId ?? null,
      seriesId: this.options.seriesId ?? null,
      userId: this.options.userId ?? null,
      traceId: this.options.traceId ?? null,
      frame: this.options.frame ?? null,
      provider: this.id,
      model: MODEL,
      input,
      error: { message: noImageMsg, cause: null, httpStatus: null },
      durationMs: Date.now() - startedAt,
    });
    throw new Error(noImageMsg);
=======
    await logImageGeneration({
      auditContext: input.auditContext,
      provider: this.id,
      model: MODEL,
      modelPrompt: userPrompt,
      refs: refLogs.map((r) => ({
        label: r.label,
        kind: r.kind,
        imageUrl: r.imageUrl,
        attached: r.attached,
        imageSlot: r.imageSlot,
      })),
      refsRequested: input.references.length,
      refsAttached,
      partsSummary,
      aspectRatio: aspect,
      success: false,
      error: `Pas d'image retournée. ${text.slice(0, 200)}`,
    });
    throw new Error(
      `Nano Banana n'a pas retourné d'image. ${text ? `Modèle : ${text.slice(0, 200)}` : ''}`,
    );
>>>>>>> 7db9430 (Améliore le pipeline de génération de scènes : export scene)
  }
}

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

<<<<<<< HEAD
=======
/**
 * Wrap the Omni-compiled prompt with explicit framing rules and a per-reference
 * legend. The order of the legend MUST match the order images are pushed into
 * the parts array — Gemini correlates by sequence.
 *
 * Critical: the keyframe is a SILENT still. Dialogue lines from the Omni
 * prompt are stripped before submission; otherwise Nano Banana renders them
 * as comic-style speech bubbles burned into the image. The dialogue is
 * meant for the audio/video phase (Kling), not for the static frame.
 */
function buildPrompt(
  omniPrompt: string,
  references: SceneKeyframeReference[],
  aspectRatio: string,
  hint: string,
): string {
  const refLegend = references
    .map((r, i) => {
      const n = i + 1;
      const type = refKindLabel(r.kind);
      const directive = refDirective(r.kind);
      return `Image ${n} is ${type} "@${r.label}": ${r.description || 'as seen in photo'}\n  ${directive}`;
    })
    .join('\n\n');

  let finalPrompt = stripNonVisualSections(omniPrompt);
  references.forEach((r, i) => {
    const n = i + 1;
    const marker = `Image ${n} (@${r.label})`;
    finalPrompt = finalPrompt.split(`<<<element_${n}>>>`).join(marker);
    finalPrompt = finalPrompt.split(`<<<image_${n}>>>`).join(marker);
  });

  const boundHint = hint ? bindReferenceMarkers(hint, references) : '';

  const characterRefs = references.filter((r) => r.kind === 'character');
  const castLockClause = buildCastLockClause(characterRefs);

  return [
    '### SYSTEM INSTRUCTION',
    'Generate a high-fidelity cinematic photograph. No text, no speech bubbles, no watermark.',
    castLockClause,
    'Reference photos attached after this text are AUTHORITATIVE for character identity (face, hair, skin tone, outfit) and location decor. Text descriptions are secondary — always match the photos.',
    `Format: ${aspectRatio} portrait orientation.`,
    '',
    '### REFERENCE LEGEND',
    refLegend,
    '',
    '### SCENE DESCRIPTION',
    finalPrompt,
    '',
    boundHint
      ? `### USER HINTS (composition & blocking only — character faces/outfits MUST still match their reference photo in the legend above)\n${boundHint}`
      : '',
    '',
    '### STYLE GUIDE',
    'Hyper-realistic cinematic movie still, high resolution, professional lighting, 8k, photorealistic.',
  ]
    .filter(Boolean)
    .join('\n');
}

function refKindLabel(kind: SceneKeyframeReference['kind']): string {
  switch (kind) {
    case 'character':
      return 'Person';
    case 'location':
      return 'Location';
    case 'continuity':
      return 'Continuity frame';
  }
}

/** Per-kind directive — mirrors nano-banana-image-editor roleDirective. */
function refDirective(kind: SceneKeyframeReference['kind']): string {
  switch (kind) {
    case 'character':
      return 'ROLE: IDENTITY reference. Match face, hair, skin tone and outfit from THIS photo. Do NOT copy the pose, background or studio lighting from this reference — re-light and re-pose this person naturally into the scene environment shown in Image 1.';
    case 'location':
      return 'ROLE: SCENE CANVAS. This is the scene environment — decor, architecture, materials and lighting. All characters must be placed and lit naturally within THIS space.';
    case 'continuity':
      return 'ROLE: CONTINUITY reference. Same shot at a later moment — preserve subjects, decor and framing from THIS photo unless the instruction explicitly overrides.';
  }
}

function buildCastLockClause(
  characterRefs: SceneKeyframeReference[],
): string {
  if (characterRefs.length === 0) {
    return 'No strangers rule: do NOT invent walk-on characters, waiters, bystanders or extras not explicitly described.';
  }
  const names = characterRefs.map((r) => `@${r.label}`).join(', ');
  return [
    `CAST LOCK: The scene contains EXACTLY ${characterRefs.length} named character(s): ${names}. Do NOT add waiters, bystanders, extras or any person not in this list.`,
    'Identity rule: each listed character MUST look like their numbered reference photo — not a generic interpretation of the text description.',
  ].join(' ');
}

/**
 * Bind catalog names to numbered image slots so the model correlates text
 * with the multimodal images that follow. Handles @Name and bare Name.
 * Must run on a string that does NOT already contain Image N (@…) markers.
 */
function bindReferenceMarkers(
  text: string,
  references: SceneKeyframeReference[],
): string {
  if (!text.trim() || references.length === 0) return text;

  let out = text;
  const indexed = references.map((ref, i) => ({ ref, slot: i + 1 }));
  const sorted = [...indexed].sort(
    (a, b) => b.ref.label.length - a.ref.label.length,
  );

  for (const { ref, slot } of sorted) {
    const marker = `Image ${slot} (@${ref.label})`;
    const name = escapeRegex(ref.label);
    // @Name → Image N (@Name)
    out = out.replace(new RegExp(`@${name}\\b`, 'gi'), marker);
    // bare Name (not already part of a marker) → Image N (@Name)
    out = out.replace(
      new RegExp(`(?<![\\w(@])\\b${name}\\b(?![\\w)])`, 'gi'),
      marker,
    );
  }
  return out;
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Drop the sections of the Omni prompt that aren't visual (## Dialogue and
 * ## References). The keyframe model should never see quoted speech — that's
 * what triggers comic-bubble rendering. The reference legend is already
 * expressed via image inputs + the bespoke refLegend above.
 */
function stripNonVisualSections(prompt: string): string {
  const lines = prompt.split('\n');
  const out: string[] = [];
  let skipping = false;
  for (const line of lines) {
    if (/^##\s+(Dialogue|References)\b/i.test(line)) {
      skipping = true;
      continue;
    }
    if (/^##\s+/.test(line)) {
      skipping = false;
    }
    if (!skipping) out.push(line);
  }
  return out.join('\n').trim();
}

>>>>>>> 7db9430 (Améliore le pipeline de génération de scènes : export scene)
async function toInlineData(
  imageUrl: string,
): Promise<{ mimeType: string; data: string } | null> {
  if (!imageUrl) return null;
  if (imageUrl.startsWith('data:')) {
    const match = imageUrl.match(/^data:([^;]+);base64,(.+)$/);
    if (!match) return null;
    return { mimeType: match[1], data: match[2] };
  }
  if (!/^https?:\/\//i.test(imageUrl)) return null;
  try {
    const res = await fetch(imageUrl);
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    const mimeType = res.headers.get('content-type') ?? 'image/png';
    return { mimeType, data: buf.toString('base64') };
  } catch (err) {
    console.error('[toInlineData] fetch failed', imageUrl, err);
    return null;
  }
}
