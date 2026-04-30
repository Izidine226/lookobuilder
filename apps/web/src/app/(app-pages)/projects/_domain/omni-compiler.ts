/**
 * Scene → Kling Omni compiler.
 *
 * Pure function. Takes the user's action + dialogue + project characters +
 * project style + the cinematic shot tags they peppered, and produces a
 * prompt that follows Kling Omni's grammar :
 *
 *   <<<element_N>>>   = character (visual identity)
 *   <<<image_N>>>     = reference photo bound to a character or scene
 *   <<<voice_N>>>     = voice ref (not yet collected, slot left for later)
 *
 * Conventions :
 *   - First character mentioned gets element_1, then 2, 3…
 *   - Each character whose project entry has an imageUrl gets a paired
 *     image_N slot — kept in lockstep with element_N for clarity.
 *   - Shot tags like [GP] are expanded inline to English prose
 *     ("close-up on the face") so Omni reads them as framing notes.
 *   - The project style block is prepended as cinematography header.
 *
 * SOLID :
 *   - Pure function : easy to unit-test, no IO, no React.
 *   - Provider-agnostic input shape : if we add another video model, we
 *     swap the compileSceneToOmni() with a sibling function and the UI
 *     swaps the export at one place.
 */

import type { StylePreset } from './style-presets';
import type { ProjectCharacter } from './types';
import {
  shotPlanByTag,
  SHOT_TAG_REGEX,
} from './shot-plan-presets';

export interface OmniSlot {
  tag: string;
  kind: 'element' | 'image' | 'voice';
  index: number;
  refId: string;
  label: string;
}

export interface OmniCompileInput {
  action: string;
  dialogue: string;
  /** Optional camera plan describing how Kling should interpolate from the
   *  start frame to the end frame. Compiled like action/dialogue so @-mentions
   *  resolve to the same element_N tags as the rest of the scene. */
  actionPlan?: string;
  characters: ProjectCharacter[];
  style: StylePreset | null;
  /**
   * Optional episode-level context. When provided, the compiler emits a
   * "## Episode context" header at the top of the prompt with the scene
   * position, episode title and a one-line recap of the PREVIOUS scene's
   * action.
   *
   * Why: starting from scene 5+ Nano Banana Pro tends to "forget" who the
   * cast is and where the action takes place — the cumulative legend gets
   * diluted in the multimodal payload. Anchoring each call with a tight,
   * always-present context block prevents drift (test report 2026-04-30 §4).
   */
  context?: SceneContext;
}

export interface SceneContext {
  episodeTitle?: string;
  /** 1-based scene index in the episode. */
  sceneIndex?: number;
  /** Total number of scenes in the episode. */
  sceneTotal?: number;
  /** One-line recap of the previous scene's action (raw FR is fine — the
   *  upstream translator handles it). Cap is enforced in the compiler. */
  previousBeat?: string;
}

export interface OmniCompileResult {
  /** The final Omni-grammar prompt, ready to paste into Kling. */
  prompt: string;
  /** Per-section compiled fragments (with @names → element_N + shot tags
   *  expanded). Useful when callers want to assemble a custom Kling brief
   *  (e.g. motion prompt = camera plan + action) without re-parsing. */
  compiled: {
    action: string;
    actionPlan: string;
    dialogue: string;
  };
  slots: OmniSlot[];
  /** Non-fatal hints surfaced to the UI (e.g. character not in catalog). */
  warnings: string[];
}

/**
 * Compile one scene into a Kling Omni prompt.
 */
export function compileSceneToOmni(
  input: OmniCompileInput,
): OmniCompileResult {
  const slots: OmniSlot[] = [];
  const warnings: string[] = [];

  // 1. Identify which catalog characters appear in the scene text. We match
  //    by exact name (case-insensitive) on the action and dialogue blobs.
  //    Order = first appearance in (action ∥ actionPlan ∥ dialogue) gives
  //    the slot index. actionPlan is included so a character first mentioned
  //    in the camera plan still gets a stable element_N tag.
  const haystack = `${input.action}\n${input.actionPlan ?? ''}\n${input.dialogue}`.toLowerCase();
  const charactersInOrder: ProjectCharacter[] = [];
  const seen = new Set<string>();
  for (const c of input.characters) {
    const name = c.name.trim();
    if (!name) continue;
    const idx = haystack.indexOf(name.toLowerCase());
    if (idx !== -1 && !seen.has(c.id)) {
      seen.add(c.id);
      charactersInOrder.push(c);
    }
  }
  // Stable order by first appearance in text.
  charactersInOrder.sort((a, b) => {
    const ia = haystack.indexOf(a.name.toLowerCase());
    const ib = haystack.indexOf(b.name.toLowerCase());
    return ia - ib;
  });

  // 2. Allocate element_N + matching image_N for each found character.
  const characterToElementTag = new Map<string, string>();
  charactersInOrder.forEach((c, i) => {
    const n = i + 1;
    const elTag = `<<<element_${n}>>>`;
    characterToElementTag.set(c.id, elTag);
    slots.push({
      tag: elTag,
      kind: 'element',
      index: n,
      refId: c.id,
      label: c.name,
    });
    if (c.imageUrl) {
      const imgTag = `<<<image_${n}>>>`;
      slots.push({
        tag: imgTag,
        kind: 'image',
        index: n,
        refId: c.id,
        label: `${c.name} (réf. visuelle)`,
      });
    } else {
      warnings.push(
        `${c.name} n'a pas de photo de référence — la cohérence visuelle ne sera pas garantie.`,
      );
    }
  });

  // 3. Substitute names in action + dialogue with element tags, and expand
  //    shot tags inline. We do these on the full text, line by line, so
  //    multi-line beats keep their structure.
  const replaceNames = (text: string): string => {
    let out = text;
    // Sort by descending name length to avoid partial replacements
    // (e.g. "Anna Maria" before "Anna").
    const sorted = [...charactersInOrder].sort(
      (a, b) => b.name.length - a.name.length,
    );
    for (const c of sorted) {
      const tag = characterToElementTag.get(c.id);
      if (!tag) continue;
      // Unicode-aware word boundary. The classic `\b` only treats ASCII
      // letters as word characters, so French names with accents (Éliott,
      // Hervé, Aïcha, Renée…) fail to match. We use lookarounds against the
      // full Unicode letter / number / underscore class with the `u` flag.
      const safe = c.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      out = out.replace(
        new RegExp(`(?<![\\p{L}\\p{N}_])${safe}(?![\\p{L}\\p{N}_])`, 'giu'),
        tag,
      );
    }
    return out;
  };

  const expandShotTags = (text: string): string =>
    text.replace(SHOT_TAG_REGEX, (full) => {
      const tagId = full.replace(/[\[\]]/g, '');
      const preset = shotPlanByTag(tagId);
      return preset ? `(${preset.prompt})` : full;
    });

  const compiledAction = expandShotTags(replaceNames(input.action.trim()));
  const compiledDialogue = expandShotTags(replaceNames(input.dialogue.trim()));
  const compiledActionPlan = input.actionPlan
    ? expandShotTags(replaceNames(input.actionPlan.trim()))
    : '';

  // Detect @-prefixed mentions that didn't bind to any element_N slot.
  // This catches LLM hallucinations / typos ("@Marrie", "@Sophie" when no
  // such character exists) so the UI can warn the user before they burn
  // a Kling credit on text Kling won't be able to ground visually.
  const knownNamesLower = new Set(
    input.characters.map((c) => c.name.trim().toLowerCase()).filter(Boolean),
  );
  const sourceTexts = [
    input.action,
    input.actionPlan ?? '',
    input.dialogue,
  ].join('\n');
  // Match @Word (Unicode letters / digits / hyphen, supports compound names).
  const mentionRegex = /@([\p{L}][\p{L}\p{N}_'\-]*(?:\s+[\p{L}][\p{L}\p{N}_'\-]*)?)/giu;
  const unresolved = new Set<string>();
  for (const m of sourceTexts.matchAll(mentionRegex)) {
    const raw = m[1].trim();
    if (!raw) continue;
    if (!knownNamesLower.has(raw.toLowerCase())) {
      unresolved.add(raw);
    }
  }
  for (const name of unresolved) {
    warnings.push(
      `@${name} ne correspond à aucun personnage du projet — vérifie l'orthographe ou ajoute-le à la bibliothèque.`,
    );
  }

  // 4. Assemble the prompt. Format kept simple : a header (style + element
  //    legend), then the action block, then the dialogue block, then the
  //    list of references at the bottom for the operator's convenience.
  const parts: string[] = [];

  // 4a. Episode context — pinned at the top so the model anchors on it
  //     before drifting into the long body. Cap each line so the block
  //     stays under ~150 tokens even on a long episode.
  const ctx = input.context;
  if (
    ctx &&
    (ctx.episodeTitle || ctx.sceneIndex || ctx.previousBeat || charactersInOrder.length > 0)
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
      parts.push(
        `Previous beat: ${truncateLine(ctx.previousBeat.trim(), 200)}`,
      );
    }
    if (charactersInOrder.length > 0) {
      const flat = charactersInOrder
        .map((c) => {
          const desc = c.description.trim();
          return desc
            ? `${c.name} (${truncateLine(desc, 80)})`
            : c.name;
        })
        .join(', ');
      parts.push(`Active cast in this scene: ${flat}.`);
    }
    parts.push('');
  }

  // Element legend so Kling knows what each tag is supposed to look like.
  if (charactersInOrder.length > 0) {
    parts.push('## Cast');
    for (const c of charactersInOrder) {
      const tag = characterToElementTag.get(c.id) ?? '';
      const desc = c.description.trim() || 'pas de description visuelle';
      parts.push(`${tag} = ${c.name} — ${desc}`);
    }
  }

  if (input.style && input.style.id !== 'natural') {
    parts.push('', '## Style');
    parts.push(input.style.prompt);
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

  // Reference image list (image_N tags) so Kling Omni binds slots properly.
  const imageSlots = slots.filter((s) => s.kind === 'image');
  if (imageSlots.length > 0) {
    parts.push('', '## References');
    for (const s of imageSlots) {
      parts.push(`${s.tag} = ${s.label}`);
    }
  }

  const prompt = parts.join('\n').trim();

  return {
    prompt,
    compiled: {
      action: compiledAction,
      actionPlan: compiledActionPlan,
      dialogue: compiledDialogue,
    },
    slots,
    warnings,
  };
}

/** Single-line cap with an ellipsis. Avoids the Episode context block
 *  ballooning when the user pastes a paragraph in a description field. */
function truncateLine(s: string, max: number): string {
  const flat = s.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}
