/**
 * Nano Banana Pro (Gemini 3 Pro Image Preview) renderer.
 *
 * Takes the neutral CompiledScene IR and returns BOTH the final text prompt
 * AND the ordered reference list — they MUST stay in sync because the model
 * correlates "Image N" in the prompt with the N-th image part in the
 * multimodal payload.
 *
 * This renderer fixes the regression introduced by commit 92ca1e9, which
 * tried to rewrite <<<element_N>>> tags from the Omni grammar without
 * accounting for locations or for the continuity anchor unshifted at index 0.
 * Here we own the ordering end-to-end and anchor references in the prose by
 * stable refId, never by array index.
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

export type NanoBananaAspectRatio = '9:16' | '16:9' | '1:1';

/** A reference image as it will appear in the multimodal payload. */
export interface NanoBananaOrderedReference {
  /** Human label shown in the legend and inline (`Image N (@Label)`). */
  label: string;
  description: string;
  imageUrl: string;
  kind: 'character' | 'location' | 'continuity';
}

export interface NanoBananaRenderOptions {
  aspectRatio?: NanoBananaAspectRatio;
  /** Free-form user notes — appended as highest-priority hint. */
  hint?: string;
  /**
   * Optional continuity anchor: when generating the END frame of a shot
   * whose START frame is already validated, pass the start frame here.
   * It will become Image 1 with a dedicated CONTINUITY CONSTRAINT block.
   */
  continuity?: {
    imageUrl: string;
    description?: string;
  };
}

export interface NanoBananaRenderResult {
  /** Final text to send as the first content part. */
  prompt: string;
  /** Images to push into the multimodal payload, in order. The first one is
   *  Image 1 in the prompt's legend, etc. Caller MUST attach in this order. */
  references: NanoBananaOrderedReference[];
}

const DEFAULT_ASPECT: NanoBananaAspectRatio = '9:16';

export function renderForNanoBanana(
  scene: CompiledScene,
  opts: NanoBananaRenderOptions = {},
): NanoBananaRenderResult {
  const aspectRatio = opts.aspectRatio ?? DEFAULT_ASPECT;
  const hint = opts.hint?.trim() ?? '';

  // 1. Decide the final reference order. Continuity first (model gives the
  //    1st image the most weight), then scene references in IR order, then
  //    drop any without an imageUrl (we can't attach those).
  const ordered: NanoBananaOrderedReference[] = [];
  if (opts.continuity?.imageUrl) {
    ordered.push({
      label: 'Image de départ — continuité spatiale',
      description:
        opts.continuity.description ??
        'Frame validée du début de ce même plan. Mêmes personnages / décor / lumière / cadrage.',
      imageUrl: opts.continuity.imageUrl,
      kind: 'continuity',
    });
  }
  for (const ref of scene.references) {
    if (!ref.imageUrl) continue;
    ordered.push({
      label: ref.label,
      description: ref.description,
      imageUrl: ref.imageUrl,
      kind: ref.kind,
    });
  }

  // 2. Map refId → "Image N (@Label)" marker for prose substitution.
  const refIdToMarker = new Map<string, string>();
  let nextIndex = opts.continuity ? 2 : 1; // continuity occupies Image 1
  for (const ref of scene.references) {
    if (!ref.imageUrl) continue;
    refIdToMarker.set(ref.refId, `Image ${nextIndex} (@${ref.label})`);
    nextIndex += 1;
  }

  // 3. Rewrite the IR text: ref tokens → markers, shot tags → English prose.
  //    Tokens for references without an image become a bare "@Label" (still
  //    useful textual mention even without the photo).
  const refsById = new Map(scene.references.map((r) => [r.refId, r]));
  const rewrite = (text: string): string => {
    let out = text.replace(REF_TOKEN_REGEX, (_, refId) => {
      const marker = refIdToMarker.get(refId);
      if (marker) return marker;
      const ref = refsById.get(refId);
      return ref ? `@${ref.label}` : '';
    });
    out = out.replace(SHOT_TAG_REGEX, (full) => {
      const tagId = full.replace(/[\[\]]/g, '');
      const preset = shotPlanByTag(tagId);
      return preset ? `(${preset.prompt})` : full;
    });
    return out.trim();
  };

  const action = rewrite(scene.action);
  const plan = rewrite(scene.actionPlan);
  // Dialogue is omitted from the keyframe prompt — including it makes the
  // model render comic-style speech bubbles burned into the image.

  // 4. Build the legend (one line per attached image).
  const legend = ordered
    .map((r, i) => {
      const n = i + 1;
      const type =
        r.kind === 'character'
          ? 'Person'
          : r.kind === 'location'
            ? 'Location'
            : 'Continuity anchor (same shot, earlier instant)';
      const desc = r.description.trim() || 'as seen in photo';
      return `Image ${n} = ${type} "@${r.label}" — ${desc}`;
    })
    .join('\n');

  // 5. Continuity constraint block — only when an anchor is attached.
  const continuityBlock = opts.continuity
    ? [
        '### CONTINUITY CONSTRAINT',
        'Image 1 is the validated START frame of this same shot.',
        'Render a LATER moment of the same shot: same characters with exact same face / outfit / hair, same set, same lighting, same camera angle.',
        'Only posture, gesture and expression evolve toward the requested end moment. Do not invent a new location or change the framing.',
      ].join('\n')
    : '';

  // 6. Style guide — append the project style block if it's not the neutral
  //    natural preset.
  const styleBlock =
    scene.style && scene.style.id !== 'natural' ? scene.style.prompt : '';

  // 7. Context block (episode title / scene index / previous beat) — same
  //    intent as Kling: anchor the model when we've moved deep into an
  //    episode and the multimodal payload is diluted.
  const ctx = scene.context;
  const contextLines: string[] = [];
  if (ctx) {
    if (ctx.episodeTitle && ctx.sceneIndex && ctx.sceneTotal) {
      contextLines.push(
        `Episode "${truncateLine(ctx.episodeTitle, 80)}", scene ${ctx.sceneIndex}/${ctx.sceneTotal}.`,
      );
    } else if (ctx.sceneIndex && ctx.sceneTotal) {
      contextLines.push(`Scene ${ctx.sceneIndex}/${ctx.sceneTotal}.`);
    }
    if (ctx.previousBeat && ctx.previousBeat.trim()) {
      contextLines.push(
        `Previous beat: ${truncateLine(ctx.previousBeat.trim(), 200)}`,
      );
    }
  }
  const contextBlock = contextLines.length
    ? `### EPISODE CONTEXT\n${contextLines.join('\n')}`
    : '';

  // 8. Final prompt assembly.
  const prompt = [
    '### SYSTEM INSTRUCTION',
    'Generate a high-fidelity cinematic photograph. No text, no speech bubbles, no watermark, no logo.',
    'STRICT FIDELITY: use the attached reference images to exactly match character faces, outfits, and the specified location.',
    `Format: ${aspectRatio} portrait orientation.`,
    '',
    ordered.length > 0 ? '### REFERENCE LEGEND' : '',
    ordered.length > 0 ? legend : '',
    ordered.length > 0 ? '' : '',
    contextBlock,
    contextBlock ? '' : '',
    continuityBlock,
    continuityBlock ? '' : '',
    '### SCENE DESCRIPTION',
    action,
    plan ? `\n### CAMERA PLAN\n${plan}` : '',
    '',
    hint ? `### USER HINTS (HIGHEST PRIORITY)\n${hint}` : '',
    hint ? '' : '',
    '### STYLE GUIDE',
    'Hyper-realistic cinematic movie still, high resolution, professional lighting, 8k, photorealistic.',
    styleBlock ? `\n${styleBlock}` : '',
  ]
    .filter((s) => s !== '')
    .join('\n')
    .trim();

  return { prompt, references: ordered };
}

function truncateLine(s: string, max: number): string {
  const flat = s.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

// Re-export for callers that want to type their references.
export type { ResolvedReference };
