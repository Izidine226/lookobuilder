/**
 * Export adapter registry.
 *
 * Keyed by (actionId, platformId). One entry = one cell in the export
 * matrix. The UI queries this to list the platforms available for a
 * given action ("Export this scene animation to: [Kling | Grok …]").
 *
 * Adapters self-register via `registerAdapter` from their own file so
 * adding a new one means a single new import without touching this
 * file's logic.
 */

import "server-only";

import type {
  ExportActionId,
  ExportAdapter,
  ExportPlatformId,
} from "./types";

const registry = new Map<string, ExportAdapter<unknown>>();

function keyOf(action: ExportActionId, platform: ExportPlatformId): string {
  return `${action}::${platform}`;
}

export function registerAdapter<TInput>(
  adapter: ExportAdapter<TInput>,
): void {
  const k = keyOf(adapter.actionId, adapter.platformId);
  if (registry.has(k)) {
    throw new Error(`[exporters] duplicate adapter for ${k}`);
  }
  registry.set(k, adapter as ExportAdapter<unknown>);
}

export function getAdapter<TInput>(
  action: ExportActionId,
  platform: ExportPlatformId,
): ExportAdapter<TInput> | undefined {
  return registry.get(keyOf(action, platform)) as
    | ExportAdapter<TInput>
    | undefined;
}

/** All platforms with an adapter for `action`, filtered to those
 *  available right now. Used by the UI to populate the platform
 *  picker. */
export function listAvailablePlatformsForAction(
  action: ExportActionId,
): Array<{ id: ExportPlatformId; label: string; url: string }> {
  const out: Array<{ id: ExportPlatformId; label: string; url: string }> = [];
  for (const [k, adapter] of registry.entries()) {
    if (!k.startsWith(`${action}::`)) continue;
    if (!adapter.isAvailable()) continue;
    out.push({
      id: adapter.platformId,
      label: adapter.platformLabel,
      url: adapter.platformUrl,
    });
  }
  return out;
}
