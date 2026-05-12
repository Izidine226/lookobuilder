/**
 * Nano Banana Pro (gemini-3-pro-image-preview) — image EDITOR provider.
 *
 * Counterpart of NanoBananaSceneImageGenerator. Same SDK, same model, same
 * env var (GEMINI_API_KEY) — but a different shape : we feed the SOURCE
 * image multimodally, then optional reference images, and ask the model to
 * re-render the scene under the user's instruction.
 *
 * Server-only. The fetch-and-base64 path lets us accept either a data URL
 * or a public HTTPS URL as the source (Supabase Storage URLs flow through
 * unchanged).
 */

import 'server-only';

import { GoogleGenAI } from '@google/genai';
import type {
  EditImageInput,
  EditImageOutput,
  EditReferenceRole,
  ImageEditor,
} from '../image-editor';

const MODEL = 'gemini-3-pro-image-preview';

export class NanoBananaImageEditor implements ImageEditor {
  readonly id = 'nano-banana-pro';
  readonly label = 'Nano Banana Pro';

  isConfigured(): boolean {
    return Boolean(process.env.GEMINI_API_KEY);
  }

  async edit(input: EditImageInput): Promise<EditImageOutput> {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      throw new Error(
        'GEMINI_API_KEY manquant — édition d\'image impossible.',
      );
    }
    const ai = new GoogleGenAI({ apiKey });

    const aspect = input.aspectRatio ?? '9:16';

    // Build the prompt. Each reference is given a TYPED legend entry that
    // tells the model EXACTLY what to copy from it and what to ignore. This
    // is what stops gallery refs from leaking unwanted elements (props,
    // other characters, backgrounds) into the output.
    const refs = input.references ?? [];
    const refLegend = refs
      .map((r, i) => {
        // i is 0-based; image index in the conversation = i + 2 (source = 1).
        const desc = r.description?.trim() ? ` — ${r.description.trim()}` : '';
        const role = r.role ?? 'general';
        const directive = roleDirective(role);
        return `Image ${i + 2}: ${r.label}${desc}\n  ${directive}`;
      })
      .join('\n\n');

    // Cast handling — split into TWO independent clauses so the model
    // doesn't confuse "may include" with "must include":
    //   1) "No strangers" — universal: don't invent walk-ons (test report
    //      2026-04-30: waiters / bystanders appearing out of nowhere).
    //   2) "Identity refs are anchors, not a shopping list" — the named
    //      subjects are ONLY drawn when the instruction itself asks for
    //      them (or when they are already visible in Image 1). Having a
    //      reference attached does NOT mean the person must be in the
    //      output (test report 2026-05-11: editing a single-person scene
    //      pulled in extra characters from the auto-injected cast).
    const identityNames = refs
      .filter((r) => r.role === 'identity')
      .map((r) => r.label);
    const noStrangersClause =
      'No strangers rule: do NOT invent new people. Do NOT add waiters, bystanders, extras or any character that was not already visible in Image 1 and is not explicitly requested in the instruction below. Same number of people as the source unless the instruction explicitly asks otherwise.';
    const identityScopeClause =
      identityNames.length > 0
        ? `Identity references provided (${identityNames.join(', ')}) are VISUAL ANCHORS to lock the face / outfit / hair of those subjects IF AND ONLY IF the instruction below names them or they are already present in Image 1. Do NOT add a listed subject to the output just because their reference is attached — references are anchors, not a shopping list.`
        : '';
    const castLockClause = [noStrangersClause, identityScopeClause]
      .filter(Boolean)
      .join(' ');

    const prompt = [
      'You are editing the FIRST image (Image 1) — the source. Output a single edited image, same aspect ratio.',
      `Output aspect ratio (mandatory): ${aspect}.`,
      refs.length > 0
        ? 'Reference images that follow Image 1 are visual anchors. EACH reference has a typed directive telling you what to copy and what to ignore. RESPECT THE TYPING STRICTLY — when a reference is tagged "POSE only", do NOT copy clothing, props, other characters, or background from it.'
        : '',
      castLockClause,
      refs.length > 0
        ? `Legend:\nImage 1: source scene to edit (everything not explicitly overridden by the instruction below stays from this image).\n\n${refLegend}`
        : '',
      '',
      input.instruction,
    ]
      .filter(Boolean)
      .join('\n');

    // Materialise every image as inlineData. The model identifies images by
    // their order in `parts`, so source MUST come first, then refs.
    const sourceInline = await toInlineData(input.imageUrl);
    if (!sourceInline) {
      throw new Error(
        `Source image illisible (URL: ${truncate(input.imageUrl, 80)}).`,
      );
    }

    const parts: Array<
      | { text: string }
      | { inlineData: { mimeType: string; data: string } }
    > = [{ text: prompt }, { inlineData: sourceInline }];

    for (const ref of refs) {
      const inline = await toInlineData(ref.imageUrl);
      if (inline) parts.push({ inlineData: inline });
      // Silently drop unreadable refs — the legend will still mention them
      // by name; the model copes when one image is missing.
    }

    let response;
    try {
      response = await ai.models.generateContent({
        model: MODEL,
        contents: [{ role: 'user', parts }],
      });
    } catch (err) {
      // biome-ignore lint/suspicious/noExplicitAny: SDK error is loosely typed
      const e = err as any;
      const cause = e?.cause?.message ?? e?.cause?.code ?? e?.cause;
      const status = e?.status ?? e?.response?.status;
      const msg = e?.message ?? 'erreur inconnue';
      console.error('[NanoBanana editor] generateContent failed', {
        model: MODEL,
        message: msg,
        status,
        cause,
        partsSummary: parts.map((p) =>
          'text' in p ? `text(${p.text.length}c)` : `image(${p.inlineData.mimeType})`,
        ),
      });
      throw new Error(
        `Nano Banana edit (${MODEL}) — ${msg}${cause ? ` [${typeof cause === 'string' ? cause : JSON.stringify(cause)}]` : ''}${status ? ` [HTTP ${status}]` : ''}`,
      );
    }

    const candidate = response.candidates?.[0];
    const candidateParts = candidate?.content?.parts ?? [];
    for (const part of candidateParts) {
      // biome-ignore lint/suspicious/noExplicitAny: SDK casing varies by version
      const p = part as any;
      const inline = p.inlineData ?? p.inline_data;
      if (inline?.data) {
        const mime: string = inline.mimeType ?? inline.mime_type ?? 'image/png';
        return {
          imageUrl: `data:${mime};base64,${inline.data}`,
          provider: this.id,
          notes:
            typeof candidate?.finishReason === 'string'
              ? `finishReason=${candidate.finishReason}`
              : undefined,
        };
      }
    }

    const text = response.text ?? '';
    throw new Error(
      `Nano Banana edit n'a pas retourné d'image. ${text ? `Modèle : ${text.slice(0, 200)}` : ''}`,
    );
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Per-role copy / don't-copy directive surfaced under each reference's
 * legend entry. Plain English (Gemini follows EN better than FR).
 */
function roleDirective(role: EditReferenceRole): string {
  switch (role) {
    case 'pose':
      // The pose reference is AUTHORITATIVE for body language. Anything in
      // the source image (Image 1) that was tied to a DIFFERENT body
      // language (e.g. an extended hand holding money, while the pose ref
      // has hands resting empty on the table) MUST be dropped, because
      // those props no longer make physical sense with the new posture.
      // We make the user's life easy — they don't have to enumerate
      // "remove the money", "remove the wallet" : the pose itself dictates
      // what stays.
      return [
        'ROLE: POSE-ONLY reference — AUTHORITATIVE for body language.',
        'Copy from THIS image: body posture, head angle, eye / gaze direction, exact hand position, finger curl, what the hands are holding (or NOT holding), facial expression, mouth shape.',
        'Do NOT copy from this image: clothing, accessories worn by the person, decor, background, lighting, camera angle, framing, other people standing nearby.',
        'IMPLICIT RULE — drop incompatible source props: if the source image (Image 1) shows the subject doing something the new pose makes impossible (hands extended holding money / a phone / a glass / a card, while the pose reference shows resting empty hands), the prop is REMOVED from the output. The pose dictates physically what is in the subject\'s hands and what their body is doing — anything from the source that contradicts the new pose disappears. Do not invent new props either; if the pose ref hands are empty, the output hands are empty.',
      ].join('\n  ');
    case 'identity':
      return 'ROLE: IDENTITY reference. Copy ONLY the named subject\'s facial features, hair, skin tone, and outfit. Do NOT copy: pose, gaze, props, decor, background, lighting, camera angle.';
    case 'lighting':
      return 'ROLE: LIGHTING reference. Copy ONLY the lighting direction, color temperature, contrast, and overall mood. Do NOT copy: subjects, clothing, decor, pose, framing.';
    case 'composition':
      return 'ROLE: COMPOSITION reference. Copy ONLY the framing / camera angle / placement of subjects in the frame. Do NOT copy: subjects\' identity, clothing, lighting, decor.';
    case 'general':
    default:
      return 'ROLE: General visual reference. Use this image as overall context for elements named in the instruction.';
  }
}

/**
 * Decode any image URL into the inline_data shape Gemini expects. Unlike the
 * generator (which only accepts data URLs), the editor must also support
 * remote URLs (Supabase Storage / xAI / arbitrary HTTPS) because that's the
 * common shape of the source image stored on a scene.
 */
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
  } catch {
    return null;
  }
}

function truncate(s: string, max: number): string {
  return s.length > max ? `${s.slice(0, max)}…` : s;
}
