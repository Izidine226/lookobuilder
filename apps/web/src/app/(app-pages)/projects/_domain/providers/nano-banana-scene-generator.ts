/**
 * Nano Banana Pro (gemini-3-pro-image-preview) — scene keyframe provider.
 *
 * Server-only. Reads GEMINI_API_KEY from the env. The reference photos are
 * fed multimodally so the generated image preserves the identity of each
 * character / location across scenes.
 */

import 'server-only';

import { GoogleGenAI } from '@google/genai';
import type {
  SceneImageGenerator,
  SceneKeyframeInput,
  SceneKeyframeOutput,
  SceneKeyframeReference,
} from '../scene-image-generator';

const MODEL = 'gemini-3-pro-image-preview';

export class NanoBananaSceneImageGenerator implements SceneImageGenerator {
  readonly id = 'nano-banana-pro';
  readonly label = 'Nano Banana Pro';

  async generate(input: SceneKeyframeInput): Promise<SceneKeyframeOutput> {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      throw new Error(
        'GEMINI_API_KEY manquant — impossible de générer l\'image-clé.',
      );
    }
    const ai = new GoogleGenAI({ apiKey });

    const aspect = input.aspectRatio ?? '9:16';
    const userPrompt = buildPrompt(input.prompt, input.references, aspect);

    // Build multimodal parts: text first, then each reference image inline.
    const parts: Array<
      | { text: string }
      | { inlineData: { mimeType: string; data: string } }
    > = [{ text: userPrompt }];

    for (const ref of input.references) {
      const inline = toInlineData(ref.imageUrl);
      if (inline) parts.push({ inlineData: inline });
    }

    const response = await ai.models.generateContent({
      model: MODEL,
      contents: [{ role: 'user', parts }],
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
 */
function buildPrompt(
  omniPrompt: string,
  references: SceneKeyframeReference[],
  aspectRatio: string,
): string {
  const refLegend = references
    .map((r, i) => {
      const role = r.kind === 'character' ? 'Personnage' : 'Lieu';
      const desc = r.description.trim() ? ` — ${r.description.trim()}` : '';
      return `Image ${i + 1} (${role}): ${r.label}${desc}`;
    })
    .join('\n');

  return [
    'Tu génères UNE image fixe (keyframe) pour une mini-série TikTok verticale.',
    `Format obligatoire : ${aspectRatio}.`,
    'Cohérence visuelle : les personnages et lieux doivent ressembler EXACTEMENT à leurs photos de référence ci-dessous.',
    '',
    references.length > 0 ? 'Légende des images de référence (ordre = numéro) :' : '',
    refLegend,
    '',
    'Scène à représenter :',
    omniPrompt,
    '',
    'Retourne UNIQUEMENT l\'image. Pas de texte.',
  ]
    .filter((s) => s !== '')
    .join('\n');
}

/**
 * Decode a data URL into the inline_data shape Gemini expects. Returns null
 * for remote URLs we can't fetch synchronously here — caller could pre-fetch
 * them upstream if needed (today we only support data URLs from Supabase
 * because the catalog uploader stores them inline).
 */
function toInlineData(
  imageUrl: string,
): { mimeType: string; data: string } | null {
  if (!imageUrl) return null;
  if (imageUrl.startsWith('data:')) {
    const match = imageUrl.match(/^data:([^;]+);base64,(.+)$/);
    if (!match) return null;
    return { mimeType: match[1], data: match[2] };
  }
  // Remote URL: not handled here. Caller must fetch + base64 first.
  return null;
}
