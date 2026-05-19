/**
 * Scene compiler — neutral intermediate representation.
 *
 * Lives BETWEEN the raw scene (action / dialogue / @mentions in FR) and any
 * provider-specific prompt (Kling Omni, Nano Banana, Gemini, OpenAI, …).
 *
 * The compiler has ONE job: resolve @mentions against the project catalog
 * and surface the result as a stable, provider-agnostic structure. Renderers
 * take this IR and produce the grammar their target model expects.
 */

import type { StylePreset } from '../style-presets';

export type RefKind = 'character' | 'location';

export interface CompilerCharacter {
  id: string;
  name: string;
  description: string;
  imageUrl: string | null;
  visualDescriptor?: string | null;
}

export interface CompilerLocation {
  id: string;
  name: string;
  description: string;
  imageUrl: string | null;
}

export interface SceneContext {
  episodeTitle?: string;
  /** 1-based scene index in the episode. */
  sceneIndex?: number;
  sceneTotal?: number;
  /** One-line recap of the previous scene's action. */
  previousBeat?: string;
}

export interface SceneCompilerInput {
  action: string;
  dialogue: string;
  /** Optional camera plan describing how to interpolate from start to end frame. */
  actionPlan?: string;
  characters: CompilerCharacter[];
  /** Locations are first-class — same treatment as characters in the IR. */
  locations: CompilerLocation[];
  style: StylePreset | null;
  context?: SceneContext;
}

/**
 * One reference resolved from the scene text — character or location.
 * `refId` is the catalog row id; renderers use it to anchor the reference
 * in their own grammar without relying on array indices (which is what
 * broke in commit 92ca1e9).
 */
export interface ResolvedReference {
  refId: string;
  kind: RefKind;
  label: string;
  description: string;
  imageUrl: string | null;
  /** 0-based position of the first @mention across action ∥ plan ∥ dialogue. */
  firstSeenAt: number;
}

/**
 * Compiled scene — the IR. Text fields keep their FR prose; @mentions are
 * normalized to `{{ref:<refId>}}` so renderers can substitute by stable id.
 *
 * Shot tags ([GP], [CP]…) are NOT expanded here — that's a rendering
 * decision (English prose, model-specific phrasing, etc.).
 */
export interface CompiledScene {
  action: string;
  dialogue: string;
  actionPlan: string;
  references: ResolvedReference[];
  style: StylePreset | null;
  context?: SceneContext;
  /** Non-fatal hints: unknown @mention, character without photo, etc. */
  warnings: string[];
}

/** Marker emitted in the IR text for each resolved mention. */
export const REF_TOKEN = (refId: string) => `{{ref:${refId}}}`;

/** Regex to scan a CompiledScene text and yield refIds in order. */
export const REF_TOKEN_REGEX = /\{\{ref:([^}]+)\}\}/g;
