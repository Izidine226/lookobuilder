/**
 * Kling AI — image-to-video provider.
 *
 * Runs ONLY on the server (imports `server-only`). The API key never
 * crosses the network boundary to the browser.
 *
 * Until KLING_ACCESS_KEY + KLING_SECRET_KEY are set in the env, animate()
 * throws a clear error so the UI can surface "add your Kling credentials".
 *
 * The actual HTTP call is kept in a single private method so swapping to
 * a different Kling endpoint version (or forking for OpenAPI client) is
 * one self-contained change.
 */

import 'server-only';

import type {
  AnimateInput,
  AnimateResult,
  VideoCapabilities,
  VideoGenerator,
} from '../video-generator';

const KLING_BASE_URL =
  process.env.KLING_BASE_URL ?? 'https://api-singapore.klingai.com';

export class KlingVideoGenerator implements VideoGenerator {
  readonly id = 'kling';
  readonly label = 'Kling AI';
  readonly capabilities: VideoCapabilities = {
    supportsEndFrame: true,
    supportsReferenceImages: false,
    // Kling-v3 accepts 5–15s in practice (5s default, longer plans are
    // billed proportionally). Using the full range so the picker exposes
    // 5 / 7 / 10 / 12 / 15 chips — the user can pick any of them.
    durationRange: [5, 15],
    supportedAspectRatios: ['9:16', '16:9', '1:1'],
    // Kling derives resolution from the model — we don't expose a knob.
    supportedResolutions: [],
    ephemeralOutputs: false,
  };

  private readonly accessKey: string | undefined;
  private readonly secretKey: string | undefined;

  constructor() {
    this.accessKey = process.env.KLING_ACCESS_KEY;
    this.secretKey = process.env.KLING_SECRET_KEY;
  }

  isConfigured(): boolean {
    return Boolean(this.accessKey && this.secretKey);
  }

  async animate(input: AnimateInput): Promise<AnimateResult> {
    if (!this.isConfigured()) {
      throw new Error(
        'Kling non configuré — ajoute KLING_ACCESS_KEY et KLING_SECRET_KEY dans .env.local.',
      );
    }

    const token = await this.signJwt();

    // Kling accepts either a public HTTP(S) URL OR pure base64 (no data-URL
    // prefix). Phase 1 stores images as `data:image/png;base64,XXX` so we
    // strip the prefix before submitting; remote URLs pass through.
    const imagePayload = stripDataUrlPrefix(input.imageUrl);
    const tailPayload = input.endImageUrl
      ? stripDataUrlPrefix(input.endImageUrl)
      : undefined;

    // 1. Create task
    // biome-ignore lint/suspicious/noExplicitAny: dynamic body
    const body: Record<string, any> = {
      // The public REST API only accepts the canonical version names —
      // 'kling-v3-omni' / 'kling-video-o1' are CLI-skill internal aliases
      // and get rejected with code 1201. Valid values for image2video are:
      //   kling-v1 / -v1-5 / -v1-6 / -v2-master / -v2-1 / -v2-1-master / -v3
      // Latest stable that supports native audio: kling-v3.
      model_name: process.env.KLING_MODEL ?? 'kling-v3',
      image: imagePayload,
      prompt: input.motionPrompt,
      duration: String(input.durationSeconds ?? 5),
      aspect_ratio: input.aspectRatio ?? '9:16',
      // Native audio: with quoted dialogue lines in the prompt, kling-v3
      // generates lip-synced speech + ambient soundscape.
      sound: 'on',
    };
    if (tailPayload) {
      // Kling's image-to-video accepts `image_tail` to interpolate from
      // start → end. Provider docs: kling-v1-6 / -v2 / -v3 all support it.
      body.image_tail = tailPayload;
    }
    const createRes = await fetch(`${KLING_BASE_URL}/v1/videos/image2video`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(body),
    });

    if (!createRes.ok) {
      const errText = await safeText(createRes);
      throw new Error(`Kling create failed (${createRes.status}): ${errText}`);
    }

    // biome-ignore lint/suspicious/noExplicitAny: external API response
    const createJson: any = await createRes.json();
    const jobId: string | undefined =
      createJson?.data?.task_id ?? createJson?.task_id;
    if (!jobId) {
      throw new Error('Kling: task_id manquant dans la réponse.');
    }

    // 2. Return queued — caller polls via getStatus() (or we could poll here
    //    synchronously, but that would hold an HTTP request open 1-2 minutes).
    return {
      provider: this.id,
      status: 'queued',
      jobId,
    };
  }

  async getStatus(jobId: string): Promise<AnimateResult> {
    if (!this.isConfigured()) {
      throw new Error('Kling non configuré.');
    }
    const token = await this.signJwt();
    const res = await fetch(
      `${KLING_BASE_URL}/v1/videos/image2video/${encodeURIComponent(jobId)}`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    if (!res.ok) {
      const errText = await safeText(res);
      throw new Error(`Kling status failed (${res.status}): ${errText}`);
    }
    // biome-ignore lint/suspicious/noExplicitAny: external API response
    const json: any = await res.json();
    const data = json?.data ?? json;
    const apiStatus: string = data?.task_status ?? 'processing';
    const videoUrl: string | undefined =
      data?.task_result?.videos?.[0]?.url ?? data?.videos?.[0]?.url;

    return {
      provider: this.id,
      jobId,
      status: mapKlingStatus(apiStatus, Boolean(videoUrl)),
      videoUrl,
      error: apiStatus === 'failed' ? data?.task_status_msg : undefined,
    };
  }

  /**
   * Kling expects a JWT signed with HS256 where `iss` is the access key and
   * the payload carries `exp` + `nbf`. We build it with a tiny local signer
   * to avoid a runtime dependency.
   */
  private async signJwt(): Promise<string> {
    if (!this.accessKey || !this.secretKey) {
      throw new Error('Kling credentials missing.');
    }
    const header = { alg: 'HS256', typ: 'JWT' };
    const now = Math.floor(Date.now() / 1000);
    const payload = {
      iss: this.accessKey,
      exp: now + 30 * 60,
      nbf: now - 5,
    };

    const enc = (obj: unknown) =>
      base64UrlEncode(new TextEncoder().encode(JSON.stringify(obj)));
    const signingInput = `${enc(header)}.${enc(payload)}`;

    const key = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(this.secretKey),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign'],
    );
    const sigBuf = await crypto.subtle.sign(
      'HMAC',
      key,
      new TextEncoder().encode(signingInput),
    );
    const sig = base64UrlEncode(new Uint8Array(sigBuf));
    return `${signingInput}.${sig}`;
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function mapKlingStatus(
  apiStatus: string,
  hasVideo: boolean,
): AnimateResult['status'] {
  if (hasVideo || apiStatus === 'succeed' || apiStatus === 'succeeded') {
    return 'ready';
  }
  if (apiStatus === 'failed') return 'error';
  if (apiStatus === 'submitted' || apiStatus === 'queued') return 'queued';
  return 'processing';
}

/**
 * Kling expects either a public URL or PURE base64 — never a data URL.
 * `data:image/png;base64,XXX` -> `XXX`, anything else passes through.
 */
function stripDataUrlPrefix(url: string): string {
  if (url.startsWith('data:')) {
    const idx = url.indexOf(';base64,');
    if (idx !== -1) return url.slice(idx + ';base64,'.length);
  }
  return url;
}

function base64UrlEncode(bytes: Uint8Array): string {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function safeText(res: Response): Promise<string> {
  try {
    return await res.text();
  } catch {
    return '<unreadable>';
  }
}
