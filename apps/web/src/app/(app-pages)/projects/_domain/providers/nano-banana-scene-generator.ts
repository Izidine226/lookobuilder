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
import { logger } from '@/lib/logging/logger';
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
        input,
        error: {
          message: msg,
          cause: typeof cause === 'string' ? cause : cause ? JSON.stringify(cause) : null,
          httpStatus: typeof status === 'number' ? status : null,
        },
        durationMs: Date.now() - startedAt,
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
        const output: SceneKeyframeOutput = {
          imageUrl: dataUrl,
          provider: this.id,
          notes: candidate?.finishReason ? `finishReason=${candidate.finishReason}` : undefined,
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
  }
}

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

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
