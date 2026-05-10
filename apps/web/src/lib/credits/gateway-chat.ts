/**
 * Thin OpenAI-compat client for our LiteLLM gateway.
 *
 * Why not use openai-node directly: we don't need the streaming /
 * threads / fine-tune surface area, and pulling in another SDK to call
 * one POST is overkill. A typed `fetch` wrapper is enough.
 *
 * SOLID: this module only knows about HTTP shapes. Pricing, balances,
 * model routing live elsewhere.
 */

import "server-only";

export type GatewayChatPart =
  | { type: "text"; text: string }
  | {
      type: "image_url";
      image_url: { url: string; detail?: "low" | "high" | "auto" };
    };

export type GatewayChatMessage = {
  role: "system" | "user" | "assistant";
  content: string | GatewayChatPart[];
};

export type GatewayChatRequest = {
  model: string;
  messages: GatewayChatMessage[];
  temperature?: number;
  max_tokens?: number;
  /** If provided, forces the model to return JSON matching this schema. */
  json_schema?: {
    name: string;
    schema: Record<string, unknown>;
    strict?: boolean;
  };
};

export type GatewayChatResponse = {
  id: string;
  model: string;
  choices: Array<{
    message: { role: string; content: string };
    finish_reason: string | null;
  }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
  };
};

/**
 * Convert a remote/data image URL into a `data:...` URL the gateway
 * accepts. Server-side: fetches the bytes, base64-encodes them. Returns
 * the original string when it's already a data URL.
 */
export async function toDataUrl(imageUrl: string): Promise<string | null> {
  if (!imageUrl) return null;
  if (imageUrl.startsWith("data:")) return imageUrl;
  if (!/^https?:\/\//i.test(imageUrl)) return null;
  try {
    const res = await fetch(imageUrl);
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    const mime = res.headers.get("content-type") ?? "image/png";
    return `data:${mime};base64,${buf.toString("base64")}`;
  } catch {
    return null;
  }
}

export class GatewayUnavailableError extends Error {
  constructor(reason: string) {
    super(`Gateway unavailable: ${reason}`);
    this.name = "GatewayUnavailableError";
  }
}

export class GatewayBudgetExhaustedError extends Error {
  constructor() {
    super(
      "Crédits LLM épuisés (budget mensuel atteint). Réessaie après le renouvellement ou contacte le support.",
    );
    this.name = "GatewayBudgetExhaustedError";
  }
}

/**
 * POST /v1/chat/completions on the gateway with the user's virtual key.
 *
 * Throws `GatewayBudgetExhaustedError` on 429, `GatewayUnavailableError`
 * when the gateway URL isn't configured, and a plain Error on other
 * non-2xx (with the proxy's body for diagnostics).
 */
export async function callGatewayChat(params: {
  litellmKey: string;
  request: GatewayChatRequest;
  /** Optional: per-call metadata merged into the proxy log. */
  metadata?: Record<string, unknown>;
  /** Override the gateway URL (defaults to LITELLM_GATEWAY_URL). */
  gatewayUrl?: string;
}): Promise<GatewayChatResponse> {
  const url = params.gatewayUrl ?? process.env.LITELLM_GATEWAY_URL;
  if (!url) {
    throw new GatewayUnavailableError("LITELLM_GATEWAY_URL not set");
  }

  const body: Record<string, unknown> = {
    model: params.request.model,
    messages: params.request.messages,
  };
  if (params.request.temperature !== undefined) {
    body.temperature = params.request.temperature;
  }
  if (params.request.max_tokens !== undefined) {
    body.max_tokens = params.request.max_tokens;
  }
  if (params.request.json_schema) {
    body.response_format = {
      type: "json_schema",
      json_schema: {
        name: params.request.json_schema.name,
        schema: params.request.json_schema.schema,
        strict: params.request.json_schema.strict ?? true,
      },
    };
  }
  if (params.metadata) {
    // LiteLLM picks up `metadata` and stores it on the spend log row.
    body.metadata = params.metadata;
  }

  const res = await fetch(`${url}/v1/chat/completions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${params.litellmKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });

  if (res.status === 429) {
    throw new GatewayBudgetExhaustedError();
  }
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Gateway HTTP ${res.status}: ${text.slice(0, 500)}`);
  }
  return (await res.json()) as GatewayChatResponse;
}
