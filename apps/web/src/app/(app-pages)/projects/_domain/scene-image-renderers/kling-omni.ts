/**
 * Kling Omni renderer.
 *
 * Takes the neutral CompiledScene IR and produces a prompt that follows
 * Kling Omni's grammar:
 *
 *   <<<element_N>>>   = character (visual identity)
 *   <<<image_N>>>     = reference photo bound to a character
 *   <<<voice_N>>>     = voice ref (reserved for future)
 *
 * Locations are NOT bound to element_N slots in Kling (the model doesn't
 * use them the same way as characters). Location tokens in the IR text are
 * collapsed back to "@Label" so Kling sees plain prose for the setting.
 *
 * This renderer is the canonical Kling output — replaces the old
 * compileSceneToOmni() body. Behavior is preserved byte-for-byte for the
 * existing Kling pipeline.
 */

import {
  shotPlanByTag,
  SHOT_TAG_REGEX,
} from '../shot-plan-presets';
import type {
  CompiledScene,
  ResolvedReference,
} from '../scene-compiler';
import { REF_TOKEN_REGEX } from '../scene-compiler';

export interface OmniSlot {
  tag: string;
  kind: 'element' | 'image' | 'voice';
  index: number;
  refId: string;
  label: string;
}

export interface KlingOmniRenderResult {
  /** Final Omni-grammar prompt. */
  prompt: string;
  /** Per-section compiled fragments — useful for callers that assemble a
   *  custom Kling brief (e.g. motion prompt = camera plan + action). */
  compiled: {
    action: string;
    actionPlan: string;
    dialogue: string;
  };
  slots: OmniSlot[];
  /** Inherited from the compiler — unresolved mentions, missing photos. */
  warnings: string[];
}

export function renderForKlingOmni(scene: CompiledScene): KlingOmniRenderResult {
  const slots: OmniSlot[] = [];

  // 1. Kling element slots — characters only, in IR order.
  const characters = scene.references.filter((r) => r.kind === 'character');
  const refIdToElementTag = new Map<string, string>();
  characters.forEach((c, i) => {
    const n = i + 1;
    const elTag = `<<<element_${n}>>>`;
    refIdToElementTag.set(c.refId, elTag);
    slots.push({
      tag: elTag,
      kind: 'element',
      index: n,
      refId: c.refId,
      label: c.label,
    });
    if (c.imageUrl) {
      slots.push({
        tag: `<<<image_${n}>>>`,
        kind: 'image',
        index: n,
        refId: c.refId,
        label: `${c.label} (réf. visuelle)`,
      });
    }
  });

  // 2. Rewrite the IR text:
  //    - character tokens → <<<element_N>>>
  //    - location tokens  → "@Label" (Kling doesn't slot locations)
  //    - shot tags        → expanded English prose
  const refsById = new Map(scene.references.map((r) => [r.refId, r]));
  const rewrite = (text: string): string => {
    let out = text.replace(REF_TOKEN_REGEX, (_, refId) => {
      const ref = refsById.get(refId);
      if (!ref) return '';
      if (ref.kind === 'character') {
        return refIdToElementTag.get(refId) ?? `@${ref.label}`;
      }
      return `@${ref.label}`;
    });
    out = out.replace(SHOT_TAG_REGEX, (full) => {
      const tagId = full.replace(/[\[\]]/g, '');
      const preset = shotPlanByTag(tagId);
      return preset ? `(${preset.prompt})` : full;
    });
    return out;
  };

  const compiledAction = rewrite(scene.action.trim());
  const compiledDialogue = rewrite(scene.dialogue.trim());
  const compiledActionPlan = scene.actionPlan ? rewrite(scene.actionPlan.trim()) : '';

  // 3. Assemble the prompt.
  const parts: string[] = [];

  // 3a. Episode context block.
  const ctx = scene.context;
  if (
    ctx &&
    (ctx.episodeTitle || ctx.sceneIndex || ctx.previousBeat || characters.length > 0)
  ) {
    parts.push('## Episode context');
    if (ctx.episodeTitle && ctx.sceneIndex && ctx.sceneTotal) {
      parts.push(
        `Episode: "${truncateLine(ctx.episodeTitle, 80)}", scene ${ctx.sceneIndex}/${ctx.sceneTotal}.`,
      );
    } else if (ctx.sceneIndex && ctx.sceneTotal) {
      parts.push(`Scene ${ctx.sceneIndex}/${ctx.sceneTotal}.`);
    }
    if (ctx.previousBeat && ctx.previousBeat.trim()) {
      parts.push(`Previous beat: ${truncateLine(ctx.previousBeat.trim(), 200)}`);
    }
    if (characters.length > 0) {
      const flat = characters
        .map((c) => {
          const desc = c.description.trim();
          return desc ? `${c.label} (${truncateLine(desc, 80)})` : c.label;
        })
        .join(', ');
      parts.push(`Active cast in this scene: ${flat}.`);
    }
    parts.push('');
  }

  // 3b. Cast legend.
  if (characters.length > 0) {
    parts.push('## Cast');
    for (const c of characters) {
      const tag = refIdToElementTag.get(c.refId) ?? '';
      const desc = c.description.trim() || 'pas de description visuelle';
      parts.push(`${tag} = ${c.label} — ${desc}`);
    }
  }

  if (scene.style && scene.style.id !== 'natural') {
    parts.push('', '## Style');
    parts.push(scene.style.prompt);
  }

  if (compiledAction) {
    parts.push('', '## Action');
    parts.push(compiledAction);
  }

  if (compiledActionPlan) {
    parts.push('', '## Camera plan');
    parts.push(compiledActionPlan);
  }

  if (compiledDialogue) {
    parts.push('', '## Dialogue');
    parts.push(compiledDialogue);
  }

  const imageSlots = slots.filter((s) => s.kind === 'image');
  if (imageSlots.length > 0) {
    parts.push('', '## References');
    for (const s of imageSlots) {
      parts.push(`${s.tag} = ${s.label}`);
    }
  }

  return {
    prompt: parts.join('\n').trim(),
    compiled: {
      action: compiledAction,
      actionPlan: compiledActionPlan,
      dialogue: compiledDialogue,
    },
    slots,
    warnings: scene.warnings,
  };
}

function truncateLine(s: string, max: number): string {
  const flat = s.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

// Re-export for callers that previously imported the per-character helpers
// from omni-compiler.ts. Kept here so the renderer is self-contained.
export type { ResolvedReference };
