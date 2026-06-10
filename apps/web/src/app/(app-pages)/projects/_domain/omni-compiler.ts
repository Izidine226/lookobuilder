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
<<<<<<< HEAD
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
=======
  const slots: OmniSlot[] = [];
  const warnings: string[] = [];

  // 1. Identify which catalog characters are VISUALLY present in the scene.
  //    We match by exact name (case-insensitive) on action + camera plan only.
  //    Dialogue is intentionally excluded: a character can be talked about
  //    without being on-screen, and should not consume a visual reference slot.
  //    Order = first appearance in (action ∥ actionPlan) gives the slot index.
  const haystack = `${input.action}\n${input.actionPlan ?? ''}`.toLowerCase();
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

  // 3. Substitute names in action (+ optional camera plan) with element tags,
  //    and expand shot tags inline. Dialogue intentionally keeps plain names
  //    so speaker labels remain human-readable downstream.
  //    We do these on the full text, line by line, so multi-line beats keep
  //    their structure.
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
  const compiledDialogue = expandShotTags(input.dialogue.trim());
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
>>>>>>> 7db9430 (Améliore le pipeline de génération de scènes : export scene)
}
