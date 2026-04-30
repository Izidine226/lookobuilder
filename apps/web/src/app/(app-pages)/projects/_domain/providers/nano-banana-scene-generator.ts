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
      const inline = toInlineData(ref.imageUrl);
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
      console.error('[NanoBanana] generateContent failed', {
        model: MODEL,
        message: msg,
        status,
        cause,
        partsSummary: parts.map((p) =>
          'text' in p ? `text(${p.text.length}c)` : `image(${p.inlineData.mimeType})`,
        ),
      });
      throw new Error(
        `Nano Banana (${MODEL}) — ${msg}${cause ? ` [${typeof cause === 'string' ? cause : JSON.stringify(cause)}]` : ''}${status ? ` [HTTP ${status}]` : ''}`,
      );
    }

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
  const refLegend = references
    .map((r, i) => {
      const role =
        r.kind === 'character'
          ? 'Personnage'
          : r.kind === 'location'
            ? 'Lieu'
            : 'Frame de référence (continuité)';
      const desc = r.description.trim() ? ` — ${r.description.trim()}` : '';
      return `Image ${i + 1} (${role}): ${r.label}${desc}`;
    })
    .join('\n');

  // Continuity anchor (e.g. start frame fed when generating the end frame):
  // we tell the model in plain language that this image is NOT a separate
  // subject — it's the SAME shot at an earlier instant. Without this hint
  // the model treats it like any other reference and may invent a new scene.
  const hasContinuityAnchor = references.some((r) => r.kind === 'continuity');
  const continuityClause = hasContinuityAnchor
    ? [
        '⚠️ CONTINUITÉ : une des images de référence ci-dessous est marquée "Frame de référence (continuité)". C\'est la frame de DÉPART de ce même plan, validée par le réalisateur.',
        'Tu dois rendre un instant POSTÉRIEUR du même plan : mêmes personnages avec mêmes traits / tenue / coiffure exactes, même décor, même lumière, même cadrage caméra. Seuls la posture, le geste et l\'expression évoluent vers le moment de fin demandé.',
        'N\'invente pas un nouveau lieu, ne change pas l\'angle de vue, ne change pas l\'éclairage.',
        '',
      ].join('\n')
    : '';

  const visualOnlyPrompt = stripNonVisualSections(omniPrompt);

  return [
    '⚠️ STRICT : génère UNE image silencieuse, sans aucun texte visible.',
    'AUCUNE bulle de dialogue, AUCUN sous-titre, AUCUNE légende, AUCUN watermark, AUCUN logo.',
    'Si tu vois du texte cité dans la description ci-dessous, c\'est ce que les personnages DIRONT plus tard en vidéo — ne l\'écris PAS dans l\'image.',
    '',
    `Format obligatoire : ${aspectRatio} (vertical TikTok).`,
    'Cohérence visuelle : les personnages et lieux doivent ressembler EXACTEMENT à leurs photos de référence ci-dessous.',
    '',
    continuityClause,
    references.length > 0 ? 'Légende des images de référence (ordre = numéro) :' : '',
    refLegend,
    '',
    'Scène à représenter (visuel uniquement) :',
    visualOnlyPrompt,
    '',
    hint
      ? `Notes additionnelles de l'utilisateur (à appliquer en priorité, n'invente rien d'autre) :\n${hint}`
      : '',
    '',
    'Rappel final : aucun texte visible nulle part dans l\'image. Que des éléments visuels.',
  ]
    .filter((s) => s !== '')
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
