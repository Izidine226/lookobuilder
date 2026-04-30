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

import type {
  EditAspectRatio,
  EditImageInput,
  EditImageOutput,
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
    form.append('model', MODEL);
    form.append('prompt', enrichPrompt(input.instruction));
    form.append('n', '1');
    form.append('size', size);

    // Source image first — gpt-image-1 treats `image[0]` as the canvas to
    // edit. References follow as additional context.
    const sourceBlob = await urlToBlob(input.imageUrl);
    if (!sourceBlob) {
      throw new Error('Source image illisible — impossible de la convertir en Blob.');
    }
    form.append('image[]', sourceBlob, fileNameFor('source', sourceBlob.type));

    const refs = (input.references ?? []).slice(0, 4);
    for (let i = 0; i < refs.length; i++) {
      const blob = await urlToBlob(refs[i].imageUrl);
      if (!blob) continue;
      form.append('image[]', blob, fileNameFor(`ref_${i + 1}`, blob.type));
    }

    let res: Response;
    try {
      res = await fetch(`${OPENAI_BASE_URL}/v1/images/edits`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}` },
        body: form,
      });
    } catch (err) {
      const e = err as Error;
      throw new Error(`OpenAI image edit — fetch failed: ${e.message}`);
    }

    if (!res.ok) {
      const body = await safeText(res);
      throw new Error(
        `OpenAI ${res.status}: ${truncate(body, 400)}`,
      );
    }

    // biome-ignore lint/suspicious/noExplicitAny: external API response
    const json: any = await res.json();
    const first = json?.data?.[0];
    const b64: string | undefined = first?.b64_json;
    const url: string | undefined = first?.url;

    if (b64) {
      return {
        imageUrl: `data:image/png;base64,${b64}`,
        provider: this.id,
      };
    }
    if (url) {
      // gpt-image-1 returns b64_json by default — but we honour the URL
      // shape if it ever comes through (cheap belt-and-suspenders).
      return { imageUrl: url, provider: this.id };
    }
    throw new Error("OpenAI n'a pas retourné d'image dans la réponse.");
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Adds a tight guardrail so OpenAI doesn't treat the source as inspiration
 *  only. Mirrors the Nano Banana wrapper. */
function enrichPrompt(instruction: string): string {
  return [
    'You are editing the FIRST image (the source). Preserve every element the instruction does not explicitly touch — same subjects, same setting, same lighting, same style.',
    'Reference images that may follow are visual anchors for elements named in the instruction; keep their identity exact.',
    'No text, no captions, no speech bubbles, no watermark anywhere in the output.',
    '',
    instruction,
  ].join('\n');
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
