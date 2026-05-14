/**
 * Nano Banana Pro (gemini-3-pro-image-preview) — scene keyframe provider.
 *
 * Server-only. Reads GEMINI_API_KEY from the env. The reference photos are
 * fed multimodally so the generated image preserves the identity of each
 * character / location across scenes.
 */

import 'server-only';

import { GoogleGenAI } from '@google/genai';
import { logger } from '@/lib/logging/logger';
import type {
  SceneImageGenerator,
  SceneKeyframeInput,
  SceneKeyframeOutput,
  SceneKeyframeReference,
} from '../scene-image-generator';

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

    const aspect = input.aspectRatio ?? '9:16';
    const userPrompt = buildPrompt(
      input.prompt,
      input.references,
      aspect,
      input.hint?.trim() ?? '',
    );

    // Build multimodal parts: text first, then each reference image inline.
    const parts: Array<
      | { text: string }
      | { inlineData: { mimeType: string; data: string } }
    > = [{ text: userPrompt }];

    for (const ref of input.references) {
      const inline = await toInlineData(ref.imageUrl);
      if (inline) parts.push({ inlineData: inline });
    }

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
        return {
          imageUrl: dataUrl,
          provider: this.id,
          notes: typeof candidate?.finishReason === 'string'
            ? `finishReason=${candidate.finishReason}`
            : undefined,
        };
      }
    }

    // No image returned: surface what the model said for debugging.
    const text = response.text ?? '';
    throw new Error(
      `Nano Banana n'a pas retourné d'image. ${text ? `Modèle : ${text.slice(0, 200)}` : ''}`,
    );
  }
}

// ---------------------------------------------------------------------------
// Prompt + helpers
// ---------------------------------------------------------------------------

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
  // 1. Clear legend for character/location mapping
  const refLegend = references
    .map((r, i) => {
      const n = i + 1;
      const type = r.kind === 'character' ? 'Person' : 'Location';
      return `Image ${n} is ${type} "@${r.label}": ${r.description || 'as seen in photo'}`;
    })
    .join('\n');

  // 2. Simple replacement: use the name directly
  let finalPrompt = stripNonVisualSections(omniPrompt);
  references.forEach((r, i) => {
    const n = i + 1;
    const marker = `Image ${n} (@${r.label})`;
    finalPrompt = finalPrompt.split(`<<<element_${n}>>>`).join(marker);
    finalPrompt = finalPrompt.split(`<<<image_${n}>>>`).join(marker);
  });

  return [
    '### SYSTEM INSTRUCTION',
    'Generate a high-fidelity cinematic photograph. No text, no speech bubbles, no watermark.',
    'STRICT FIDELITY: Use the attached reference images to exactly match character faces, outfits, and location details.',
    `Format: ${aspectRatio} portrait orientation.`,
    '',
    '### REFERENCE LEGEND',
    refLegend,
    '',
    '### SCENE DESCRIPTION',
    finalPrompt,
    '',
    hint ? `### USER HINTS (HIGHEST PRIORITY)\n${hint}` : '',
    '',
    '### STYLE GUIDE',
    'Hyper-realistic cinematic movie still, high resolution, professional lighting, 8k, photorealistic.',
  ]
    .filter(Boolean)
    .join('\n');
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
