/**
 * OpenAI DALL-E 3 — text-to-image FALLBACK for scene keyframe generation.
 *
 * Used ONLY when the user picks the OpenAI engine AND provides zero
 * reference images. With refs ≥ 1, the action routes to OpenAIImageEditor
 * (gpt-image-2 via /v1/images/edits) instead, because DALL-E 3 cannot
 * accept any image input — its API is text-only.
 *
 * Keep this provider lean: the upstream caller already compiles a clean
 * scratch prompt via compileFreeGenerateInstruction. We only attach the
 * style / no-text guardrails (everything else duplicates the upstream
 * compiler and just dilutes the prompt).
 */

import 'server-only';

import { logImageGeneration } from '../image-generation-logger';
import type {
  SceneImageGenerator,
  SceneKeyframeInput,
  SceneKeyframeOutput,
} from '../scene-image-generator';

const OPENAI_BASE_URL = process.env.OPENAI_BASE_URL ?? 'https://api.openai.com';
const MODEL = 'dall-e-3';

export class OpenAISceneImageGenerator implements SceneImageGenerator {
  readonly id = 'openai-dall-e-3';
  readonly label = 'OpenAI DALL-E 3 (fallback texte sans réfs)';

  async generate(input: SceneKeyframeInput): Promise<SceneKeyframeOutput> {
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) {
      throw new Error('OPENAI_API_KEY manquant — génération DALL-E impossible.');
    }

    const aspect = input.aspectRatio ?? '9:16';
    const size =
      aspect === '1:1'
        ? '1024x1024'
        : aspect === '16:9'
          ? '1792x1024'
          : '1024x1792';

    const prompt = buildPrompt(input.prompt, input.hint?.trim() ?? '');

    const res = await fetch(`${OPENAI_BASE_URL}/v1/images/generations`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: MODEL,
        prompt,
        n: 1,
        size,
        response_format: 'b64_json',
      }),
    });

    if (!res.ok) {
      const body = await res.text();
      const errMsg = `OpenAI DALL-E error (${res.status}): ${body.slice(0, 500)}`;
      await logImageGeneration({
        auditContext: input.auditContext,
        provider: this.id,
        model: MODEL,
        modelPrompt: prompt,
        refs: input.references.map((r) => ({
          label: r.label,
          kind: r.kind,
          imageUrl: r.imageUrl,
          attached: false,
        })),
        refsRequested: input.references.length,
        refsAttached: 0,
        partsSummary: [
          `text-only DALL-E (refs ${input.references.length} NOT sent — text-only API)`,
        ],
        aspectRatio: aspect,
        openAIMeta: {
          model: MODEL,
          size,
          endpoint: `${OPENAI_BASE_URL}/v1/images/generations`,
        },
        success: false,
        error: errMsg,
      });
      throw new Error(errMsg);
    }

    const json = await res.json();
    const b64 = json.data?.[0]?.b64_json;
    if (!b64) {
      await logImageGeneration({
        auditContext: input.auditContext,
        provider: this.id,
        model: MODEL,
        modelPrompt: prompt,
        refs: input.references.map((r) => ({
          label: r.label,
          kind: r.kind,
          imageUrl: r.imageUrl,
          attached: false,
        })),
        refsRequested: input.references.length,
        refsAttached: 0,
        partsSummary: ['text-only DALL-E — no image refs attached'],
        aspectRatio: aspect,
        success: false,
        error: "DALL-E n'a pas retourné d'image.",
      });
      throw new Error("DALL-E n'a pas retourné d'image.");
    }

    const dataUrl = `data:image/png;base64,${b64}`;
    await logImageGeneration({
      auditContext: input.auditContext,
      provider: this.id,
      model: MODEL,
      modelPrompt: prompt,
      refs: input.references.map((r) => ({
        label: r.label,
        kind: r.kind,
        imageUrl: r.imageUrl,
        attached: false,
      })),
      refsRequested: input.references.length,
      refsAttached: 0,
      partsSummary: [
        `text-only DALL-E (refs ${input.references.length} listed in prompt legend only — NOT sent as images)`,
      ],
      aspectRatio: aspect,
      openAIMeta: {
        model: MODEL,
        size,
        endpoint: `${OPENAI_BASE_URL}/v1/images/generations`,
      },
      success: true,
      outputImageUrl: dataUrl,
    });

    return {
      imageUrl: dataUrl,
      provider: this.id,
      notes: `dall-e-3, size=${size}`,
    };
  }
}

/**
 * Thin wrapper around the upstream-compiled prompt. We add style guardrails
 * (cinematic, no-text) and an optional per-call hint, but we no longer
 * re-inject an "Edit this image" clause nor try to substitute the dead
 * <<<element_N>>> markers — DALL-E 3 receives the compiled scratch prompt
 * verbatim with style anchors on top.
 */
function buildPrompt(scratchPrompt: string, hint: string): string {
  return [
    'HYPER-REALISTIC CINEMATIC PHOTOGRAPHY. 8k resolution, professional movie lighting. NO CARTOON STYLE. NO TEXT, NO LOGOS, NO WATERMARKS, NO SPEECH BUBBLES.',
    scratchPrompt,
    hint ? `USER HINT: ${hint}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');
}
