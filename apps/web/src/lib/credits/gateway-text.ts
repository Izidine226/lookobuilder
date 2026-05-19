/**
 * One-stop helper for routing a text/JSON LLM call through the LiteLLM
 * gateway on behalf of a specific user.
 *
 * Why this exists: every server action / Inngest worker that calls an LLM
 * must (a) ensure the user has a virtual key, (b) hit the gateway with it,
 * and (c) tag the request with the user id so the webhook can bill the
 * right ledger. Inlining that triple in every callsite produced the bug
 * we just fixed (calls going direct to Gemini, bypassing credits).
 *
 * Two surfaces:
 *   - `callGatewayChatForUser`   — OpenAI-compat shape (system/user/JSON-schema).
 *   - `generateJsonForUser`      — convenience: returns parsed JSON of type T.
 *
 * Also exports `geminiSchemaToJsonSchema` so callers that already have a
 * Gemini `responseSchema` (Type.OBJECT / Type.STRING / …) can reuse it
 * without manual rewriting.
 */

import "server-only";

import {
  callGatewayChat,
  type GatewayChatMessage,
  type GatewayChatResponse,
} from "./gateway-chat";
import { ensureLiteLlmKey } from "./litellm-keys";
import { featureMaxTokens } from "./text-cost-estimator";

export type GatewayCallOptions = {
  userId: string;
  /** Tag for the webhook + admin UI. Free-form, but try to reuse across callers. */
  feature: string;
  /** Optional scope (scene id, project id) merged into request metadata. */
  scope?: Record<string, unknown>;
};

export type GatewayJsonRequest = {
  model: string;
  systemInstruction?: string;
  userMessage: string | GatewayChatMessage["content"];
  temperature?: number;
  maxTokens?: number;
  /** OpenAI json_schema; pass `geminiSchemaToJsonSchema(...)` if migrating. */
  jsonSchema: {
    name: string;
    schema: Record<string, unknown>;
    /** Default true. Set false for permissive schemas (rare). */
    strict?: boolean;
  };
};

/**
 * Routes a chat completion through the gateway with the user's key.
 * Surfaces the raw response (use this when you need usage stats or
 * non-JSON output).
 */
export async function callGatewayChatForUser(
  opts: GatewayCallOptions & {
    request: Parameters<typeof callGatewayChat>[0]["request"];
  },
): Promise<GatewayChatResponse> {
  const { litellm_key } = await ensureLiteLlmKey(opts.userId);
  // Enforce the per-feature output cap server-side. The cap is the
  // contract behind the upper-bound credit estimate shown in the UI —
  // if the call site supplied a smaller `max_tokens`, we honour it;
  // otherwise we apply the feature default.
  const cap = featureMaxTokens(opts.feature);
  const request = {
    ...opts.request,
    max_tokens: Math.min(opts.request.max_tokens ?? cap, cap),
  };
  return callGatewayChat({
    litellmKey: litellm_key,
    request,
    metadata: {
      looko_user_id: opts.userId,
      feature: opts.feature,
      ...(opts.scope ?? {}),
    },
  });
}

/**
 * Convenience wrapper for "system prompt + user message + JSON schema →
 * parsed object of type T". Throws on empty / non-JSON / schema-fail.
 */
export async function generateJsonForUser<T>(
  opts: GatewayCallOptions & { request: GatewayJsonRequest },
): Promise<T> {
  const messages: GatewayChatMessage[] = [];
  if (opts.request.systemInstruction) {
    messages.push({ role: "system", content: opts.request.systemInstruction });
  }
  messages.push({ role: "user", content: opts.request.userMessage });

  const res = await callGatewayChatForUser({
    userId: opts.userId,
    feature: opts.feature,
    scope: opts.scope,
    request: {
      model: opts.request.model,
      messages,
      temperature: opts.request.temperature,
      max_tokens: opts.request.maxTokens,
      json_schema: {
        name: opts.request.jsonSchema.name,
        schema: opts.request.jsonSchema.schema,
        strict: opts.request.jsonSchema.strict ?? true,
      },
    },
  });

  const text = res.choices[0]?.message?.content ?? "";
  if (!text.trim()) {
    throw new Error("Réponse vide du modèle.");
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error("Réponse non-JSON du modèle.");
  }
}

/**
 * Converts a Gemini `responseSchema` (using the `Type` enum: "OBJECT",
 * "STRING", "ARRAY", "NUMBER", "BOOLEAN", "INTEGER") into a standard JSON
 * Schema object accepted by OpenAI's `json_schema` response_format.
 *
 * OpenAI strict mode requires:
 *   - every object has `additionalProperties: false`
 *   - every property is listed in `required`
 * We apply both automatically (Gemini ignores them).
 */
// biome-ignore lint/suspicious/noExplicitAny: schema is dynamic by design
export function geminiSchemaToJsonSchema(input: any): any {
  if (input == null || typeof input !== "object") return input;

  // biome-ignore lint/suspicious/noExplicitAny: schema is dynamic by design
  const out: Record<string, any> = {};
  for (const [key, value] of Object.entries(input)) {
    if (key === "type" && typeof value === "string") {
      out.type = value.toLowerCase();
    } else if (key === "items") {
      out.items = geminiSchemaToJsonSchema(value);
    } else if (key === "properties" && value && typeof value === "object") {
      out.properties = Object.fromEntries(
        Object.entries(value as Record<string, unknown>).map(([k, v]) => [
          k,
          geminiSchemaToJsonSchema(v),
        ]),
      );
    } else {
      out[key] = value;
    }
  }

  if (out.type === "object" && out.properties) {
    out.additionalProperties = false;
    // OpenAI strict mode wants ALL declared properties required. If the
    // Gemini schema already had a required[], we expand it to cover the
    // full key set — fields the caller treats as optional must be
    // expressed as `nullable: true` on the property itself, not by
    // omitting them from required.
    out.required = Object.keys(out.properties);
  }

  return out;
}
