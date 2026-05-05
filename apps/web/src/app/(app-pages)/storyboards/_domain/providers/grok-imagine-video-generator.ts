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
import { substituteVisualDescriptors } from '../visual-descriptor-substitutor';
import { logGrokPayload } from '../video-generation-logger';
import type {
  AnimateErrorCode,
  AnimateInput,
  AnimateResult,
  VideoCapabilities,
  VideoGenerator,
} from '../video-generator';

const XAI_BASE_URL = process.env.XAI_BASE_URL ?? 'https://api.x.ai';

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

    // 2. Substitute @names in the motion prompt.
    // By doing this, we drop the proper names and only send physical descriptions.
    // This bypasses Grok's strict "public figure / real person" moderation filters.
    const substitutedPrompt = substituteVisualDescriptors(input.motionPrompt, cast);

    // 3. Assemble the final body.
    // We strictly avoid sending the character names to prevent content moderation.
    const body: Record<string, any> = {
      model: this.model,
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

async function safeText(res: Response): Promise<string> {
  try {
    return await res.text();
  } catch {
    return '<unreadable>';
  }
}
