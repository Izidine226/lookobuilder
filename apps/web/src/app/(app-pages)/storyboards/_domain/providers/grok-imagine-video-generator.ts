/**
 * xAI Grok Imagine — image-to-video provider.
 *
 * Docs: https://docs.x.ai/developers/model-capabilities/video/generation
 *
 * Async flow:
 *   POST /v1/videos/generations  → { request_id }
 *   GET  /v1/videos/{request_id} → { status: pending|done|expired|failed,
 *                                    video?: { url, duration } }
 *
 * Notes / capabilities:
 *   - Auth: simple Bearer XAI_API_KEY (no JWT signing dance, unlike Kling).
 *   - Start image: HTTPS URL OR base64 data URI — both accepted directly.
 *   - End frame: NOT supported by Grok. AnimateInput.endImageUrl is dropped.
 *   - Reference images: supported (multi-image conditioning) and mutually
 *     exclusive with `image`. We prefer single-image when both are provided
 *     (more deterministic for shot-by-shot animation).
 *   - Duration: 1–15 s.
 *   - Aspect ratios: 1:1 / 16:9 / 9:16 / 4:3 / 3:4 / 3:2 / 2:3.
 *   - Resolution: 480p (default) | 720p.
 *   - Output URLs are EPHEMERAL — capabilities.ephemeralOutputs=true so the
 *     caller knows it must persist before the link rots.
 *
 * Runs ONLY on the server. Imports `server-only` so it never bundles into
 * the client.
 */

import 'server-only';
// substituteVisualDescriptors replaced by Grok-specific substituteForGrok below
import { logGrokPayload } from '../video-generation-logger';
import type {
  AnimateErrorCode,
  AnimateInput,
  AnimateResult,
  VideoCapabilities,
  VideoGenerator,
} from '../video-generator';

const XAI_BASE_URL = process.env.XAI_BASE_URL ?? 'https://api.x.ai';
const SYSTEM_INSTRUCTIONS =
  " Strictly maintain the reference image's composition and framing. Do not add any new characters or subjects not explicitly mentioned. Ensure visual consistency. No text overlays.";
const GROK_PROMPT_LIMIT = 3900;

export interface GrokPayloadPreviewInput {
  model: string;
  imageUrl: string;
  motionPrompt: string;
  durationSeconds?: number;
  aspectRatio?: AnimateInput['aspectRatio'];
  resolution?: AnimateInput['resolution'];
  cast: Array<{ name: string; visualDescriptor: string | null }>;
}

export interface GrokPayloadPreviewResult {
  originalPrompt: string;
  substitutedPrompt: string;
  body: Record<string, any>;
}

export function buildGrokPayloadPreview(
  input: GrokPayloadPreviewInput,
): GrokPayloadPreviewResult {
  // Keep character names in the final prompt for readability and explicit
  // speaker mapping (Cast legend already binds names to descriptors).
  let substitutedPrompt = input.motionPrompt;

  const maxContentLength = GROK_PROMPT_LIMIT - SYSTEM_INSTRUCTIONS.length;
  if (substitutedPrompt.length > maxContentLength) {
    substitutedPrompt = truncateAtSentence(substitutedPrompt, maxContentLength);
  }
  substitutedPrompt += SYSTEM_INSTRUCTIONS;

  const body: Record<string, any> = {
    model: input.model,
    prompt: substitutedPrompt,
    image: { url: input.imageUrl },
  };
  if (input.durationSeconds) {
    body.duration = clamp(input.durationSeconds, 1, 15);
  }
  if (input.aspectRatio) body.aspect_ratio = input.aspectRatio;
  if (input.resolution && input.resolution !== '1080p') {
    body.resolution = input.resolution;
  }

  return {
    originalPrompt: input.motionPrompt,
    substitutedPrompt,
    body,
  };
}

export class GrokImagineVideoGenerator implements VideoGenerator {
  readonly id = 'grok-imagine';
  readonly label = 'Grok Imagine';
  readonly capabilities: VideoCapabilities = {
    supportsEndFrame: false,
    supportsReferenceImages: true,
    durationRange: [1, 15],
    supportedAspectRatios: [
      '1:1',
      '16:9',
      '9:16',
      '4:3',
      '3:4',
      '3:2',
      '2:3',
    ],
    supportedResolutions: ['480p', '720p'],
    ephemeralOutputs: true,
  };

  private readonly apiKey: string | undefined;
  private readonly model: string;

  constructor() {
    this.apiKey = process.env.XAI_API_KEY;
    this.model = process.env.GROK_IMAGINE_MODEL ?? 'grok-imagine-video';
  }

  isConfigured(): boolean {
    return Boolean(this.apiKey);
  }

  async animate(input: AnimateInput): Promise<AnimateResult> {
    if (!this.isConfigured()) {
      return errorResult('auth', 'Grok Imagine non configuré — ajoute XAI_API_KEY dans .env.local.');
    }

    // 1. Prepare descriptors for substitution and the Cast section.
    const cast = (input.references ?? []).map((r) => ({
      name: r.label,
      visualDescriptor: r.visualDescriptor ?? null,
    }));

    const preview = buildGrokPayloadPreview({
      model: this.model,
      imageUrl: input.imageUrl,
      motionPrompt: input.motionPrompt,
      durationSeconds: input.durationSeconds,
      aspectRatio: input.aspectRatio,
      resolution: input.resolution,
      cast,
    });
    const { substitutedPrompt, body } = preview;

    const res = await fetch(`${XAI_BASE_URL}/v1/videos/generations`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      return errorFromResponse(this.id, res, await safeText(res));
    }

    // biome-ignore lint/suspicious/noExplicitAny: external API response
    const json: any = await res.json();
    const requestId: string | undefined = json?.request_id ?? json?.id;
    if (!requestId) {
      return errorResult(
        'unknown',
        'Grok Imagine: request_id manquant dans la réponse.',
      );
    }

    logGrokPayload({
      jobId: requestId,
      model: this.model,
      originalPrompt: input.motionPrompt,
      substitutedPrompt,
      cast,
      body,
    }).catch((e) => console.error('[grok-log]', e));

    return {
      provider: this.id,
      status: 'queued',
      jobId: requestId,
    };
  }

  async getStatus(jobId: string): Promise<AnimateResult> {
    if (!this.isConfigured()) {
      return errorResult('auth', 'Grok Imagine non configuré.');
    }
    const res = await fetch(
      `${XAI_BASE_URL}/v1/videos/${encodeURIComponent(jobId)}`,
      { headers: this.headers() },
    );
    if (!res.ok) {
      return { ...errorFromResponse(this.id, res, await safeText(res)), jobId };
    }
    // biome-ignore lint/suspicious/noExplicitAny: external API response
    const json: any = await res.json();
    return mapStatusResponse(this.id, jobId, json);
  }

  private headers(): HeadersInit {
    return {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${this.apiKey}`,
    };
  }
}

// ---------------------------------------------------------------------------
// Mapping helpers
// ---------------------------------------------------------------------------

// biome-ignore lint/suspicious/noExplicitAny: external API response
function mapStatusResponse(provider: string, jobId: string, json: any): AnimateResult {
  const apiStatus: string = json?.status ?? 'pending';
  const videoUrl: string | undefined = json?.video?.url;

  switch (apiStatus) {
    case 'done':
      return {
        provider,
        jobId,
        status: 'ready',
        videoUrl,
      };
    case 'failed':
      return {
        provider,
        jobId,
        status: 'error',
        errorCode: classifyXaiCode(json?.error?.code),
        error:
          json?.error?.message ?? 'Grok Imagine: génération échouée.',
      };
    case 'expired':
      return {
        provider,
        jobId,
        status: 'error',
        errorCode: 'expired',
        error: 'Grok Imagine: la requête a expiré.',
      };
    case 'pending':
    default:
      return { provider, jobId, status: 'processing' };
  }
}

function classifyXaiCode(code: unknown): AnimateErrorCode {
  if (typeof code !== 'string') return 'unknown';
  const c = code.toLowerCase();
  if (c.includes('moderation') || c.includes('content_policy')) return 'moderation';
  if (c.includes('auth') || c.includes('unauthorized')) return 'auth';
  if (c.includes('rate') || c.includes('quota')) return 'quota';
  if (c.includes('invalid') || c.includes('validation')) return 'invalid_input';
  return 'unknown';
}

function errorFromResponse(provider: string, res: Response, body: string): AnimateResult {
  let code: AnimateErrorCode = 'provider_down';
  if (res.status === 401 || res.status === 403) code = 'auth';
  else if (res.status === 429) code = 'quota';
  else if (res.status === 400 || res.status === 422) code = 'invalid_input';
  return {
    provider,
    status: 'error',
    errorCode: code,
    error: `Grok Imagine ${res.status}: ${truncate(body, 300)}`,
  };
}

function errorResult(code: AnimateErrorCode, message: string): AnimateResult {
  return { provider: 'grok-imagine', status: 'error', errorCode: code, error: message };
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function truncate(s: string, max: number): string {
  return s.length > max ? `${s.slice(0, max)}…` : s;
}

/**
 * Truncate a prompt at the last complete sentence boundary (newline or period)
 * before `maxLen`. Falls back to a hard cut if no boundary is found.
 */
function truncateAtSentence(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text;
  const slice = text.slice(0, maxLen);
  const lastNewline = slice.lastIndexOf('\n');
  const lastPeriod = slice.lastIndexOf('. ');
  const boundary = Math.max(lastNewline, lastPeriod);
  if (boundary > maxLen * 0.5) {
    return text.slice(0, boundary + 1).trimEnd();
  }
  return slice.trimEnd();
}

/**
 * Grok-specific substitution: replaces @Name with a unique short physical
 * identifier (30-60 chars) that's used EVERY time the character is mentioned.
 * Unlike the generic substitutor that uses "the man"/"the woman" for repeat
 * mentions, this ensures Grok can distinguish multiple characters of the
 * same gender.
 */
function substituteForGrok(
  text: string,
  cast: Array<{ name: string; visualDescriptor: string | null }>,
): string {
  if (!text || !cast.length) return text;

  const sorted = [...cast].sort((a, b) => b.name.length - a.name.length);
  const lines = text.split('\n');
  let inDialogueSection = false;

  const out = lines.map((line) => {
    if (/^\s*##\s+/.test(line)) {
      inDialogueSection = /^\s*##\s+(dialogue|dialog)\b/i.test(line);
      return line;
    }
    if (inDialogueSection) return line;

    let replaced = line;
    for (const person of sorted) {
      const tag = buildGrokTag(person.visualDescriptor);
      const escapedName = person.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(`(?:@)?\\b${escapedName}\\b`, 'gu');
      replaced = replaced.replace(regex, tag);
    }
    return replaced;
  });

  return out.join('\n');
}

/**
 * Build a unique, short physical tag from a visual descriptor.
 * Extracts gender + one distinguishing trait (hair or main clothing item).
 * Examples:
 *   "Femme noire, queue de cheval, blazer fuchsia" → "the black woman in fuchsia blazer"
 *   "Homme arabe, costume bleu marine" → "the arab man in navy suit"
 */
function buildGrokTag(descriptor: string | null): string {
  if (!descriptor) return 'the character';

  const d = descriptor.toLowerCase();

  // Gender
  let gender = 'person';
  if (/femme|fille|woman|girl/.test(d)) gender = 'woman';
  else if (/homme|garçon|man|boy/.test(d)) gender = 'man';

  // Ethnicity / skin tone (first distinguishing trait)
  let ethnicity = '';
  if (/noire|black/.test(d)) ethnicity = 'black ';
  else if (/blanche|white/.test(d)) ethnicity = 'white ';
  else if (/arabe|arab/.test(d)) ethnicity = 'arab ';
  else if (/métis|mixed/.test(d)) ethnicity = 'mixed-race ';
  else if (/asiati|asian/.test(d)) ethnicity = 'asian ';

  // Hair (most distinguishing visual cue)
  let hair = '';
  const hairMatch = d.match(
    /queue de cheval|chignon|bob|boucl[ée]s?|liss?es?|blond|brun|roux|tress|dreadlock|afro|messy bun|carré/,
  );
  if (hairMatch) {
    const h = hairMatch[0];
    if (/queue de cheval/.test(h)) hair = ', high ponytail';
    else if (/chignon/.test(h)) hair = ', bun';
    else if (/messy bun/.test(h)) hair = ', messy bun';
    else if (/bob|carré/.test(h)) hair = ', bob haircut';
    else if (/boucl/.test(h)) hair = ', curly hair';
    else if (/liss/.test(h)) hair = ', straight hair';
    else if (/blond/.test(h)) hair = ', blonde';
    else if (/brun/.test(h)) hair = ', brunette';
    else hair = `, ${h}`;
  }

  // Main clothing item
  let clothing = '';
  const clothingMatch = d.match(
    /blazer\s+\w+|costume\s+[\w\s]+(?:marine|noir|gris)|robe\s+\w+|crop top\s+\w+|chemisier?\s+\w+|veste\s+\w+/,
  );
  if (clothingMatch) {
    clothing = ` in ${clothingMatch[0].slice(0, 25)}`;
  }

  return `the ${ethnicity}${gender}${hair}${clothing}`.trim();
}

async function safeText(res: Response): Promise<string> {
  try {
    return await res.text();
  } catch {
    return '<unreadable>';
  }
}
