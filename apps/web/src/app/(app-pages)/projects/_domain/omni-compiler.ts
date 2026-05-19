/**
 * Scene → Kling Omni compiler (compat shim).
 *
 * Historical entry point used across the project. Reimplemented as:
 *   compileScene()  → neutral CompiledScene IR
 *   renderForKlingOmni()  → Kling-specific prompt
 *
 * The public signature is preserved so existing callers in
 * scene-animate-pipeline, scenes.ts, SimpleSceneEditor, OmniPromptPanel
 * keep working unchanged.
 *
 * New code should import compileScene + the renderer it needs directly,
 * never this shim.
 */

import { compileScene } from './scene-compiler';
import type { SceneContext } from './scene-compiler';
import { renderForKlingOmni } from './scene-image-renderers/kling-omni';
import type { OmniSlot } from './scene-image-renderers/kling-omni';
import type { StylePreset } from './style-presets';
import type { ProjectCharacter } from './types';

export type { OmniSlot, SceneContext };

export interface OmniCompileInput {
  action: string;
  dialogue: string;
  actionPlan?: string;
  characters: ProjectCharacter[];
  style: StylePreset | null;
  context?: SceneContext;
}

export interface OmniCompileResult {
  prompt: string;
  compiled: {
    action: string;
    actionPlan: string;
    dialogue: string;
  };
  slots: OmniSlot[];
  warnings: string[];
}

export function compileSceneToOmni(
  input: OmniCompileInput,
): OmniCompileResult {
  const compiled = compileScene({
    action: input.action,
    dialogue: input.dialogue,
    actionPlan: input.actionPlan,
    characters: input.characters,
    // Kling pipeline doesn't pass locations today — keep behavior identical
    // by defaulting to an empty list. The Nano Banana flow uses compileScene
    // directly and DOES pass locations.
    locations: [],
    style: input.style,
    context: input.context,
  });
  return renderForKlingOmni(compiled);
}
