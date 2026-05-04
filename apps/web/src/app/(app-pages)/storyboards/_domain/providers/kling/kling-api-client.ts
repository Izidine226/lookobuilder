/**
 * Kling API client — SRP: HTTP transport + JWT signing.
 *
 * Provider classes (v3, v3-omni, v1-6) depend on the abstract
 * `KlingApiClient` interface, not on `fetch`. Lets tests substitute an
 * in-memory client without mocking the network layer.
 */

import 'server-only';

export interface KlingApiClient {
  /** POST a job to a Kling create endpoint. Returns the raw JSON body. */
  // biome-ignore lint/suspicious/noExplicitAny: external API JSON
  post(path: string, body: Record<string, unknown>): Promise<any>;
  /** GET a Kling status endpoint. Returns the raw JSON body. */
  // biome-ignore lint/suspicious/noExplicitAny: external API JSON
  get(path: string): Promise<any>;
  /** Whether KLING_ACCESS_KEY + KLING_SECRET_KEY are present in the env. */
  isConfigured(): boolean;
}

const DEFAULT_BASE_URL =
  process.env.KLING_BASE_URL ?? 'https://api-singapore.klingai.com';

export class KlingOfficialApiClient implements KlingApiClient {
  private readonly baseUrl: string;
  private readonly accessKey: string | undefined;
  private readonly secretKey: string | undefined;

  constructor(opts?: { baseUrl?: string }) {
    this.baseUrl = opts?.baseUrl ?? DEFAULT_BASE_URL;
    this.accessKey = process.env.KLING_ACCESS_KEY;
    this.secretKey = process.env.KLING_SECRET_KEY;
  }

  isConfigured(): boolean {
    return Boolean(this.accessKey && this.secretKey);
  }

  // biome-ignore lint/suspicious/noExplicitAny: external API JSON
  async post(path: string, body: Record<string, unknown>): Promise<any> {
    this.assertConfigured();
    const token = await this.signJwt();
    console.log(`[Kling] POST ${path}`, redactBody(body));
    const res = await fetch(`${this.baseUrl}${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const errText = await safeText(res);
      console.error(`[Kling] POST ${path} → ${res.status}`, errText);
      throw new Error(`Kling POST ${path} failed (${res.status}): ${errText}`);
    }
    const json = await res.json();
    console.log(`[Kling] POST ${path} → ${res.status}`, {
      task_id: json?.data?.task_id ?? json?.task_id,
      code: json?.code,
      message: json?.message,
    });
    return json;
  }

  // biome-ignore lint/suspicious/noExplicitAny: external API JSON
  async get(path: string): Promise<any> {
    this.assertConfigured();
    const token = await this.signJwt();
    const res = await fetch(`${this.baseUrl}${path}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      const errText = await safeText(res);
      throw new Error(`Kling GET ${path} failed (${res.status}): ${errText}`);
    }
    return res.json();
  }

  private assertConfigured(): void {
    if (!this.isConfigured()) {
      throw new Error(
        'Kling non configuré — ajoute KLING_ACCESS_KEY et KLING_SECRET_KEY dans .env.local.',
      );
    }
  }

  /**
   * Kling expects a JWT signed with HS256: `iss` = access key, payload
   * carries `exp` + `nbf`. Built with WebCrypto to avoid a runtime dep.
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
// Shared helpers (used by the provider classes too)
// ---------------------------------------------------------------------------

/**
 * Kling expects either a public URL or PURE base64 — never a data URL.
 * `data:image/png;base64,XXX` -> `XXX`, anything else passes through.
 */
export function stripDataUrlPrefix(url: string): string {
  if (url.startsWith('data:')) {
    const idx = url.indexOf(';base64,');
    if (idx !== -1) return url.slice(idx + ';base64,'.length);
  }
  return url;
}

import type { AnimateResult } from '../../video-generator';

export function mapKlingStatus(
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

function base64UrlEncode(bytes: Uint8Array): string {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Trim huge base64 image payloads out of the log so the dev terminal
 *  stays readable. We only care about endpoint, model_name, image
 *  counts, and other text fields when debugging. */
function redactBody(body: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(body)) {
    if (typeof v === 'string' && v.length > 200) {
      out[k] = `<${v.length} chars>`;
    } else if (Array.isArray(v)) {
      out[k] = `<array len=${v.length}>`;
    } else {
      out[k] = v;
    }
  }
  return out;
}

async function safeText(res: Response): Promise<string> {
  try {
    return await res.text();
  } catch {
    return '<unreadable>';
  }
}
