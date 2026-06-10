/**
 * OpenAI gpt-image-2 — image EDITOR provider.
 *
 * Sibling adapter to NanoBananaImageEditor. Same `ImageEditor` contract,
 * different SaaS — lets the user compare quality / fidelity on the same
 * input via the picker (and optionally the A/B mode).
 *
 * Endpoint: POST https://api.openai.com/v1/images/edits  (multipart/form-data)
 *   image[]   = source image + optional reference images, in order
 *   prompt    = English instruction (already compiled by the caller)
 *   model     = 'gpt-image-2' (default, released 2026-04-21) | 'gpt-image-1'
 *               via OPENAI_IMAGE_EDIT_MODEL env var. DALL-E 2 / 3 are
 *               text-to-image only and aren't supported on /edits.
 *   n         = 1
 *   size      = '1024x1024' | '1024x1536' (9:16) | '1536x1024' (16:9)
 *
 * Response: JSON { data: [{ b64_json: '<base64>' }] } — we re-wrap as a
 * data URL so callers consume it the same way as Nano Banana's output.
 *
 * Notes vs gpt-image-1:
 *   - gpt-image-2 ALWAYS runs at high fidelity. The `input_fidelity` param
 *     no longer exists — we never sent it, so no change.
 *   - Text rendering jumped from ~60% to ~99% accuracy.
 *   - 4K + custom dimensions supported (we still ship 1024-class for cost).
 *   - `background: "transparent"` is unsupported on gpt-image-2 — we never
 *     send that field, so safe.
 *
 * Operational:
 *   - Size mapping picks the closest portrait dims for 9:16.
 *   - The API accepts up to 16 reference images per request — we cap at
 *     5 (source + 4 refs), same ceiling as the rest of the pipeline.
 *   - Server-only. OPENAI_API_KEY never crosses the client boundary.
 */

import 'server-only';

import { logImageGeneration } from '../image-generation-logger';
import { bindReferenceMarkers } from '../bind-reference-markers';
import type {
  EditAspectRatio,
  EditImageInput,
  EditImageOutput,
  EditReferenceRole,
  ImageEditor,
} from '../image-editor';

const OPENAI_BASE_URL =
  process.env.OPENAI_BASE_URL ?? 'https://api.openai.com';
const MODEL = process.env.OPENAI_IMAGE_EDIT_MODEL ?? 'gpt-image-2';

export class OpenAIImageEditor implements ImageEditor {
  readonly id = 'openai-gpt-image-2';
  readonly label = 'OpenAI GPT-Image 2';

  isConfigured(): boolean {
    return Boolean(process.env.OPENAI_API_KEY);
  }

  async edit(input: EditImageInput): Promise<EditImageOutput> {
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) {
      throw new Error(
        'OPENAI_API_KEY manquant — édition GPT-Image-1 impossible.',
      );
    }

    const aspect: EditAspectRatio = input.aspectRatio ?? '9:16';
    const size = aspectToOpenAISize(aspect);

    // Build multipart form. The OpenAI SDK isn't pinned in this repo; using
    // raw fetch + FormData keeps the dependency surface flat (same approach
    // as the Kling / Grok / Nano Banana adapters).
    const form = new FormData();
    const refs = (input.references ?? []).slice(0, 4);
    const boundInstruction = bindReferenceMarkers(input.instruction, refs);
    const modelPrompt = enrichPrompt(boundInstruction, refs);

    form.append('model', MODEL);
    form.append('prompt', modelPrompt);
    form.append('n', '1');
    form.append('size', size);

    // Source image first — gpt-image-1 treats `image[0]` as the canvas to
    // edit. References follow as additional context.
    const sourceBlob = await urlToBlob(input.imageUrl);
    if (!sourceBlob) {
      throw new Error('Source image illisible — impossible de la convertir en Blob.');
    }
    form.append('image[]', sourceBlob, fileNameFor('source', sourceBlob.type));

    const refLogs: Array<{
      label: string;
      kind?: string;
      role?: string;
      imageUrl: string;
      attached: boolean;
      imageSlot?: number;
    }> = [];
    let refsAttached = 0;
    let nextSlot = 2;
    for (let i = 0; i < refs.length; i++) {
      const blob = await urlToBlob(refs[i].imageUrl);
      if (!blob) {
        console.warn('[OpenAI editor] ref dropped — could not fetch URL', {
          label: refs[i].label,
          role: refs[i].role,
          urlPrefix: refs[i].imageUrl.slice(0, 60),
        });
        refLogs.push({
          label: refs[i].label,
          kind: refs[i].kind,
          role: refs[i].role,
          imageUrl: refs[i].imageUrl,
          attached: false,
        });
        continue;
      }
      form.append('image[]', blob, fileNameFor(`ref_${i + 1}`, blob.type));
      refsAttached++;
      refLogs.push({
        label: refs[i].label,
        kind: refs[i].kind,
        role: refs[i].role,
        imageUrl: refs[i].imageUrl,
        attached: true,
        imageSlot: nextSlot++,
      });
    }

    const partsSummary = [
      `text(prompt, ${modelPrompt.length} chars)`,
      `image[0] source (${sourceBlob.type})`,
      ...refLogs
        .filter((r) => r.attached)
        .map((r) => `image[${(r.imageSlot ?? 1) - 1}] ref ${r.label}`),
    ];

    const writeLog = async (payload: {
      success: boolean;
      error?: string;
      outputImageUrl?: string;
    }) => {
      await logImageGeneration({
        auditContext: input.auditContext,
        provider: this.id,
        model: MODEL,
        modelPrompt,
        sourceImageUrl: input.imageUrl,
        refs: refLogs,
        refsRequested: refs.length,
        refsAttached,
        partsSummary,
        aspectRatio: aspect,
        openAIMeta: {
          model: MODEL,
          size,
          endpoint: `${OPENAI_BASE_URL}/v1/images/edits`,
        },
        ...payload,
      });
    };

    let res: Response;
    try {
      res = await fetch(`${OPENAI_BASE_URL}/v1/images/edits`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}` },
        body: form,
      });
    } catch (err) {
      const e = err as Error;
      await writeLog({ success: false, error: e.message });
      throw new Error(`OpenAI image edit — fetch failed: ${e.message}`);
    }

    if (!res.ok) {
      const body = await safeText(res);
      const errMsg = `OpenAI ${res.status}: ${truncate(body, 400)}`;
      await writeLog({ success: false, error: errMsg });
      throw new Error(errMsg);
    }

    // biome-ignore lint/suspicious/noExplicitAny: external API response
    const json: any = await res.json();
    const first = json?.data?.[0];
    const b64: string | undefined = first?.b64_json;
    const url: string | undefined = first?.url;

    if (b64) {
      const dataUrl = `data:image/png;base64,${b64}`;
      await writeLog({ success: true, outputImageUrl: dataUrl });
      return {
        imageUrl: dataUrl,
        provider: this.id,
      };
    }
    if (url) {
      await writeLog({ success: true, outputImageUrl: url });
      return { imageUrl: url, provider: this.id };
    }
    await writeLog({
      success: false,
      error: "OpenAI n'a pas retourné d'image dans la réponse.",
    });
    throw new Error("OpenAI n'a pas retourné d'image dans la réponse.");
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Build the enriched prompt that GPT-Image receives.
 *
 * Mirrors the Nano Banana approach: every reference image gets a numbered
 * legend entry with a typed role directive. Without this the model receives
 * images[1..N] but has no idea which is which, and tends to ignore them.
 *
 * image[0] = source (Image 1)
 * image[1..N] = references (Image 2, 3, …)
 */
function enrichPrompt(
  instruction: string,
  refs: Array<{ label: string; description?: string; role?: EditReferenceRole }>,
): string {
  const refLegend = refs
    .map((r, i) => {
      const desc = r.description?.trim() ? ` — ${r.description.trim()}` : '';
      const directive = openAIRoleDirective(r.role ?? 'general');
      return `Image ${i + 2}: ${r.label}${desc}\n  ${directive}`;
    })
    .join('\n\n');

  return [
    'You are editing Image 1 (the source). Preserve every element the instruction does not explicitly touch — same subjects, same setting, same lighting, same style.',
    refs.length > 0
      ? 'Additional reference images follow Image 1. EACH has a typed role directive below — RESPECT IT STRICTLY.'
      : '',
    'No text, no captions, no speech bubbles, no watermark anywhere in the output.',
    refs.length > 0
      ? `\nREFERENCE LEGEND:\nImage 1: source image to edit.\n\n${refLegend}`
      : '',
    '',
    instruction,
  ]
    .filter(Boolean)
    .join('\n');
}

/**
 * Per-role directive for OpenAI. Kept intentionally close to the Nano Banana
 * version (roleDirective) so both models receive equivalent guidance.
 */
function openAIRoleDirective(role: EditReferenceRole): string {
  switch (role) {
    case 'pose':
      return 'ROLE: POSE-ONLY reference. Copy ONLY the body posture, head angle, gaze direction, hand position, and facial expression. Do NOT copy clothing, props, background, lighting, or other people from this image. Anything in Image 1 that contradicts the new pose (an extended hand holding an object while the pose shows hands at rest, etc.) is REMOVED.';
    case 'identity':
      return "ROLE: IDENTITY reference. Copy ONLY this subject's facial features, hair, skin tone and outfit. Do NOT copy pose, gaze, props, background, lighting, or camera angle.";
    case 'lighting':
      return 'ROLE: LIGHTING reference. Copy ONLY the lighting direction, color temperature, contrast and overall mood. Do NOT copy subjects, clothing, decor, pose, or framing.';
    case 'composition':
      return 'ROLE: COMPOSITION reference. Copy ONLY the framing, camera angle, and placement of subjects in frame. Do NOT copy subject identities, clothing, lighting, or decor.';
    case 'general':
    default:
      return 'ROLE: General visual anchor. Actively draw from this image: replicate its lighting palette, color grade, mood, spatial composition and dominant visual elements (background, setting, props, atmosphere). Where the instruction does not prescribe something different, default to what this reference shows. Do NOT copy the identities, faces or clothing of subjects in this reference unless they already appear in Image 1.';
  }
}

function aspectToOpenAISize(aspect: EditAspectRatio): string {
  switch (aspect) {
    case '9:16':
      return '1024x1536';
    case '16:9':
      return '1536x1024';
    case '1:1':
    default:
      return '1024x1024';
  }
}

/**
 * Convert any image URL into a Blob suitable for FormData. Handles:
 *   - data URLs (most uploads)
 *   - HTTPS URLs (Supabase Storage / xAI / Imagen)
 * Returns null on failure so the caller can drop the reference silently.
 */
async function urlToBlob(imageUrl: string): Promise<Blob | null> {
  if (!imageUrl) return null;
  if (imageUrl.startsWith('data:')) {
    const match = imageUrl.match(/^data:([^;]+);base64,(.+)$/);
    if (!match) return null;
    const mimeType = match[1];
    const bin = Buffer.from(match[2], 'base64');
    return new Blob([bin], { type: mimeType });
  }
  if (!/^https?:\/\//i.test(imageUrl)) return null;
  try {
    const res = await fetch(imageUrl);
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    const mimeType = res.headers.get('content-type') ?? 'image/png';
    return new Blob([buf], { type: mimeType });
  } catch {
    return null;
  }
}

function fileNameFor(stub: string, mime: string): string {
  const ext = mime.includes('jpeg')
    ? 'jpg'
    : mime.includes('webp')
      ? 'webp'
      : 'png';
  return `${stub}.${ext}`;
}

function truncate(s: string, max: number): string {
  return s.length > max ? `${s.slice(0, max)}…` : s;
}

async function safeText(res: Response): Promise<string> {
  try {
    return await res.text();
  } catch {
    return '<unreadable>';
  }
}
