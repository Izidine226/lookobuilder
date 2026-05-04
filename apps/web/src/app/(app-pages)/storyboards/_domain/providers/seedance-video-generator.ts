/**
 * Seedance 2.0 Fast — image-to-video provider (ByteDance, via the official
 * BytePlus ModelArk endpoint).
 *
 * Console : https://console.byteplus.com/modelark
 * Docs    : https://docs.byteplus.com/en/docs/ModelArk
 *
 * Async flow:
 *   POST /api/v3/contents/generations/tasks       → { id }
 *   GET  /api/v3/contents/generations/tasks/{id}  → { id, status, content: { video_url } }
 *
 * Why the official endpoint :
 *   - Authentication uses the project's `ark-...` API key (different from
 *     third-party gateways like seedanceapi.org).
 *   - Native multi-image (up to 9 images per request) for character /
 *     location / style references.
 *   - Native audio generation (toggle via `generate_audio: true`).
 *   - Supported model IDs : `doubao-seedance-2-0-260128` (standard) or
 *     `doubao-seedance-2-0-fast-260128` (fast — what we ship by default).
 *   - Resolution + ratio selectable explicitly (480p → 2K, 16:9 → 1:1 → adaptive).
 *
 * Server-only — ARK_API_KEY never crosses the client boundary.
 */

import 'server-only';

import { ensureHttpsUrl } from '@/data/user/lib/ensure-https-url';

import type {
  AnimateErrorCode,
  AnimateInput,
  AnimateResult,
  VideoCapabilities,
  VideoGenerator,
  VideoResolution,
} from '../video-generator';

/**
 * BytePlus regional base URLs. The model is the same; pick the region
 * closest to your audience (or whichever one your ARK key was provisioned
 * against). Override with ARK_BASE_URL when needed.
 */
const ARK_DEFAULT_BASE_URL =
  process.env.ARK_BASE_URL ?? 'https://ark.ap-southeast.bytepluses.com';

export class SeedanceVideoGenerator implements VideoGenerator {
  readonly id = 'seedance-2-fast';
  readonly label = 'Seedance 2.0 Fast';
  readonly capabilities: VideoCapabilities = {
    // ARK accepts up to 9 images, including a "first_frame" + "last_frame"
    // pattern. We expose end-frame support via the `endImageUrl` field.
    supportsEndFrame: true,
    supportsReferenceImages: true,
    durationRange: [4, 15],
    supportedAspectRatios: ['9:16', '16:9', '1:1', '4:3', '3:4'],
    // Fast variant is capped at 720p in the docs; standard model goes up
    // to 2K. We expose the safe overlap so the picker doesn't propose a
    // value the API will reject.
    supportedResolutions: ['480p', '720p'],
    ephemeralOutputs: true, // 24h URL expiry on ARK
  };

  private readonly apiKey: string | undefined;
  private readonly model: string;

  constructor() {
    // Accept either ARK_API_KEY (canonical) or the legacy SEEDANCE_API_KEY
    // for back-compat with the earlier gateway adapter.
    this.apiKey = process.env.ARK_API_KEY ?? process.env.SEEDANCE_API_KEY;
    // Model ID prefix differs between regions :
    //   - BytePlus (international)     : `dreamina-seedance-2-0-fast-260128`
    //   - Volcengine ARK (China)       : `doubao-seedance-2-0-fast-260128`
    // We default to the BytePlus naming since that's what the project's
    // current ARK key is provisioned against. Override via env when needed.
    this.model =
      process.env.SEEDANCE_MODEL ?? 'dreamina-seedance-2-0-fast-260128';
  }

  isConfigured(): boolean {
    return Boolean(this.apiKey);
  }

  async animate(input: AnimateInput): Promise<AnimateResult> {
    if (!this.isConfigured()) {
      return errorResult(
        'auth',
        'Seedance non configuré — ajoute ARK_API_KEY dans .env.local (clé BytePlus ModelArk).',
      );
    }

    if (!input.imageUrl) {
      return errorResult(
        'invalid_input',
        'Seedance: une image de départ est requise.',
      );
    }

    // BytePlus ARK rejects data URLs — every image must be HTTPS. We
    // materialise data URLs to the `transient-uploads` bucket here so the
    // upstream orchestrator stays provider-agnostic (this is a Seedance
    // concern, not a generic concern). Upload happens in parallel to
    // avoid serial latency when there are several refs.
    let materialisedKeyframe: string;
    let materialisedEndFrame: string | undefined;
    let materialisedRefs: Array<{ url: string; label: string; kind?: 'character' | 'location' }>;
    try {
      const refsIn =
        input.references ??
        (input.referenceImageUrls ?? []).map((url, i) => ({
          url,
          label: `Subject ${i + 1}`,
          kind: 'character' as const,
        }));
      const [keyframe, endFrame, ...refs] = await Promise.all([
        ensureHttpsUrl(input.imageUrl, { filenameHint: 'seedance-keyframe' }),
        input.endImageUrl
          ? ensureHttpsUrl(input.endImageUrl, { filenameHint: 'seedance-end' })
          : Promise.resolve(undefined),
        ...refsIn.map((r, i) =>
          ensureHttpsUrl(r.url, {
            filenameHint: `seedance-ref-${i}-${r.label}`,
          }),
        ),
      ]);
      materialisedKeyframe = keyframe;
      materialisedEndFrame = endFrame;
      materialisedRefs = refsIn.map((r, i) => ({
        ...r,
        url: refs[i],
      }));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'upload error';
      return errorResult(
        'invalid_input',
        `Seedance ne peut animer que des URLs HTTPS — upload Storage échoué : ${msg}`,
      );
    }
    const refUrls = materialisedRefs.map((r) => r.url);

    // BytePlus ARK constraint : first_frame / last_frame and
    // reference_image roles are MUTUALLY EXCLUSIVE on the same request.
    // We pick a mode dynamically :
    //
    //   - No refs           → first/last frame mode (interpolation)
    //   - Refs present       → reference mode (the keyframe joins the refs
    //                          as the first reference, no role tag)
    //
    // When refs are passed alongside an end frame, we DROP the end frame
    // because reference mode doesn't support tail interpolation. The
    // upstream Nano Banana fallback can bake characters into a keyframe
    // for callers who need both — but we don't support both natively.
    const useReferenceMode = materialisedRefs.length > 0;

    const promptText = useReferenceMode
      ? buildLegendedPrompt(input.motionPrompt, materialisedRefs, {
          hasEndFrame: false, // reference mode drops the end frame
          mode: 'reference',
        })
      : input.motionPrompt;

    // biome-ignore lint/suspicious/noExplicitAny: dynamic content array
    const content: Array<Record<string, any>> = [
      { type: 'text', text: promptText },
    ];

    if (useReferenceMode) {
      // Reference mode : keyframe + refs all share role: 'reference_image'.
      // Cap to 9 total images (ARK hard limit).
      const allRefs: string[] = [
        materialisedKeyframe,
        ...refUrls.filter((u) => u !== materialisedKeyframe),
      ];
      for (const url of allRefs.slice(0, 9)) {
        content.push({
          type: 'image_url',
          image_url: { url },
          role: 'reference_image',
        });
      }
    } else {
      // First/last frame interpolation mode (no refs).
      content.push({
        type: 'image_url',
        image_url: { url: materialisedKeyframe },
        role: 'first_frame',
      });
      if (materialisedEndFrame) {
        content.push({
          type: 'image_url',
          image_url: { url: materialisedEndFrame },
          role: 'last_frame',
        });
      }
    }

    // biome-ignore lint/suspicious/noExplicitAny: dynamic body
    const body: Record<string, any> = {
      model: this.model,
      content,
      ratio: input.aspectRatio ?? '9:16',
      resolution: pickResolution(
        input.resolution,
        this.capabilities.supportedResolutions,
      ),
      duration: clampDuration(input.durationSeconds ?? 5),
      // Seedance 2.0 ships native audio (dialogue + sfx + bgm). On by
      // default — the dialogue timeline embedded in our motion prompt
      // drives lip-sync.
      generate_audio: true,
      watermark: false,
    };

    let res: Response;
    try {
      res = await fetch(
        `${ARK_DEFAULT_BASE_URL}/api/v3/contents/generations/tasks`,
        {
          method: 'POST',
          headers: this.headers(),
          body: JSON.stringify(body),
        },
      );
    } catch (err) {
      const e = err as Error;
      return errorResult('provider_down', `Seedance fetch failed: ${e.message}`);
    }

    if (!res.ok) {
      return errorFromResponse(this.id, res, await safeText(res));
    }

    // biome-ignore lint/suspicious/noExplicitAny: external API response
    const json: any = await res.json();
    const taskId: string | undefined = json?.id ?? json?.data?.id;
    if (!taskId) {
      return errorResult('unknown', 'Seedance: id de tâche manquant.');
    }
    return {
      provider: this.id,
      status: 'queued',
      jobId: taskId,
    };
  }

  async getStatus(jobId: string): Promise<AnimateResult> {
    if (!this.isConfigured()) {
      return errorResult('auth', 'Seedance non configuré.');
    }
    const url = `${ARK_DEFAULT_BASE_URL}/api/v3/contents/generations/tasks/${encodeURIComponent(jobId)}`;
    let res: Response;
    try {
      res = await fetch(url, { headers: this.headers() });
    } catch (err) {
      const e = err as Error;
      return {
        ...errorResult('provider_down', `Seedance status fetch failed: ${e.message}`),
        jobId,
      };
    }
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
// Helpers
// ---------------------------------------------------------------------------

function buildLegendedPrompt(
  motionPrompt: string,
  refs: NonNullable<AnimateInput['references']>,
  opts: {
    hasEndFrame: boolean;
    /** 'reference' = all images are reference_images, keyframe is Image 1.
     *  'first-last' = Image 1 is first frame, Image 2 (if any) is last frame,
     *                  refs follow at Image N+. */
    mode: 'reference' | 'first-last';
  },
): string {
  const lines: string[] = [];
  if (opts.mode === 'reference') {
    lines.push(
      '- Image 1 : the SCENE anchor — start the action in this setting / decor / lighting.',
    );
    refs.forEach((r, i) => {
      const idx = i + 2; // 1-based, after the keyframe
      if (r.kind === 'location') {
        lines.push(
          `- Image ${idx} : the location named "${r.label}" — copy decor / architecture / lighting from this image.`,
        );
      } else {
        lines.push(
          `- Image ${idx} : the IDENTITY of the character named "${r.label}". Whenever the prompt or dialogue mentions ${r.label}, the on-screen person matches THIS image (face, hair, skin tone, outfit). Lip-sync ${r.label}'s lines to this person — never to anyone else.`,
        );
      }
    });
  } else {
    lines.push(
      '- Image 1 : the start frame of the scene (the action begins HERE — keep this decor / lighting).',
    );
    if (opts.hasEndFrame) {
      lines.push(
        '- Image 2 : the end frame of the scene (the action ends HERE — interpolate between Image 1 and Image 2).',
      );
    }
    const offset = opts.hasEndFrame ? 3 : 2;
    refs.forEach((r, i) => {
      const idx = offset + i;
      if (r.kind === 'location') {
        lines.push(
          `- Image ${idx} : the location named "${r.label}" — copy decor / architecture / lighting.`,
        );
      } else {
        lines.push(
          `- Image ${idx} : the IDENTITY of the character named "${r.label}". Lip-sync ${r.label}'s lines to this person — never to anyone else.`,
        );
      }
    });
  }

  const namedSubjects = refs
    .filter((r) => r.kind !== 'location')
    .map((r) => r.label);
  return [
    'IMAGE LEGEND (read carefully — voices and identities depend on it):',
    ...lines,
    '',
    namedSubjects.length > 0
      ? `Cast lock: the video may ONLY contain ${namedSubjects.join(', ')}. Do NOT introduce strangers / waiters / passersby.`
      : '',
    '',
    motionPrompt,
  ]
    .filter(Boolean)
    .join('\n');
}

function clampDuration(value: number): number {
  // ARK Seedance accepts integers in [4, 15]. Snap to int + clamp.
  const v = Math.round(value);
  if (v < 4) return 4;
  if (v > 15) return 15;
  return v;
}

function pickResolution(
  requested: VideoResolution | undefined,
  supported: readonly VideoResolution[],
): string {
  if (requested && supported.includes(requested)) return requested;
  // Default to 720p on Fast variant (best quality/cost ratio).
  return '720p';
}

// biome-ignore lint/suspicious/noExplicitAny: external API response
function mapStatusResponse(provider: string, jobId: string, json: any): AnimateResult {
  const apiStatus: string =
    json?.status ?? json?.data?.status ?? 'queued';
  const videoUrl: string | undefined =
    json?.content?.video_url ??
    json?.data?.content?.video_url ??
    json?.video_url;

  switch (apiStatus.toLowerCase()) {
    case 'succeeded':
    case 'success':
    case 'done':
      return { provider, jobId, status: 'ready', videoUrl };
    case 'failed':
    case 'error':
      return {
        provider,
        jobId,
        status: 'error',
        error:
          json?.error?.message ??
          json?.message ??
          'Seedance: génération échouée.',
        errorCode: 'unknown',
      };
    case 'expired':
      return {
        provider,
        jobId,
        status: 'error',
        error: 'Seedance: la tâche a expiré.',
        errorCode: 'expired',
      };
    case 'cancelled':
    case 'canceled':
      return {
        provider,
        jobId,
        status: 'error',
        error: 'Seedance: la tâche a été annulée.',
        errorCode: 'unknown',
      };
    case 'queued':
    case 'pending':
      return { provider, jobId, status: 'queued' };
    case 'running':
    case 'processing':
    case 'in_progress':
    default:
      return { provider, jobId, status: 'processing' };
  }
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
    error: `Seedance ${res.status}: ${truncate(body, 300)}`,
  };
}

function errorResult(code: AnimateErrorCode, message: string): AnimateResult {
  return {
    provider: 'seedance-2-fast',
    status: 'error',
    errorCode: code,
    error: message,
  };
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
