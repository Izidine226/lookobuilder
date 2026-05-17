/**
 * Compiles the Reposition form into a precise English instruction for the
 * image editor. Pure function — no I/O, no SDK calls — so it's trivially
 * unit-testable and can run on either the client or the server.
 *
 * Why a separate module : we want the *exact same* compiled instruction the
 * model will see to be visible to the user (preview pane in the dialog).
 * Co-locating this with the dialog component would tangle pure logic with
 * React state, making both harder to test and to share.
 */

export type CameraAngle =
  | 'front'
  | 'three_quarter_left'
  | 'three_quarter_right'
  | 'profile_left'
  | 'profile_right'
  | 'back'
  | 'top_down'
  | 'low_angle';

export type CameraDistance =
  | 'extreme_close_up'
  | 'close_up'
  | 'medium_close_up'
  | 'medium'
  | 'wide'
  | 'extreme_wide';

export type CameraHeight = 'eye_level' | 'high' | 'low';

/** Every option pre-translated to the EN phrase Nano Banana follows best. */
const ANGLE_PHRASE: Record<CameraAngle, string> = {
  front: 'front-facing camera, subject looking straight at the lens',
  three_quarter_left: 'three-quarter angle from the camera-left side',
  three_quarter_right: 'three-quarter angle from the camera-right side',
  profile_left: 'side profile, subject facing camera-left',
  profile_right: 'side profile, subject facing camera-right',
  back: 'back of the subject, camera behind them',
  top_down: 'top-down bird\'s-eye angle looking down on the subject',
  low_angle: 'low angle looking up toward the subject',
};

const DISTANCE_PHRASE: Record<CameraDistance, string> = {
  extreme_close_up: 'extreme close-up, framing tight on the eyes / mouth',
  close_up: 'close-up of the face, head and shoulders only',
  medium_close_up: 'medium close-up, head down to mid-chest',
  medium: 'medium shot, framed from the waist up',
  wide: 'wide shot showing the full body and immediate surroundings',
  extreme_wide: 'extreme wide shot, subject small in the environment',
};

const HEIGHT_PHRASE: Record<CameraHeight, string> = {
  eye_level: 'camera at the subject\'s eye level',
  high: 'camera placed above the subject\'s eye line',
  low: 'camera placed below the subject\'s eye line',
};

/** UI-friendly French labels for the picker. */
export const ANGLE_LABELS: Record<CameraAngle, string> = {
  front: 'Face',
  three_quarter_left: '3/4 gauche',
  three_quarter_right: '3/4 droite',
  profile_left: 'Profil gauche',
  profile_right: 'Profil droit',
  back: 'Dos',
  top_down: 'Plongée',
  low_angle: 'Contre-plongée',
};

export const DISTANCE_LABELS: Record<CameraDistance, string> = {
  extreme_close_up: 'Très gros plan',
  close_up: 'Gros plan',
  medium_close_up: 'Plan rapproché',
  medium: 'Plan moyen',
  wide: 'Plan large',
  extreme_wide: 'Plan très large',
};

export const HEIGHT_LABELS: Record<CameraHeight, string> = {
  eye_level: 'Niveau des yeux',
  high: 'Au-dessus',
  low: 'En dessous',
};

export interface RepositionInput {
  angle: CameraAngle;
  distance: CameraDistance;
  height: CameraHeight;
  /** Lock identity / setting / lighting. Default true everywhere — flipping
   *  any of these off lets the model take more creative liberty. */
  preserveSubjects: boolean;
  preserveSetting: boolean;
  preserveLighting: boolean;
  /** Optional free-text addendum the user can append ("le visage plus
   *  inquiet", "lumière dorée"). */
  extra?: string;
  /** True when the user picked a POSE-only reference. The compiler then
   *  emits the "pose dominates source" clause so the model knows to drop
   *  any source props (money in hand, etc.) that no longer fit the new
   *  body language — without the user having to list them. */
  hasPoseReference?: boolean;
}

/**
 * Build an English instruction Nano Banana Pro can act on. We frame it as a
 * RE-RENDER of the same scene from a different camera position, NOT as a
 * crop / 2D edit — otherwise the model occasionally returns the original
 * image untouched.
 */
export function compileRepositionInstruction(input: RepositionInput): string {
  const parts: string[] = [
    'Re-render the EXACT same scene from a different camera position. This is a reframe, not a remake.',
    `Camera setup: ${ANGLE_PHRASE[input.angle]}, ${DISTANCE_PHRASE[input.distance]}, ${HEIGHT_PHRASE[input.height]}.`,
    // Hard rules : keep the cast count + the location identical. Without
    // these clauses the model occasionally adds / removes characters or
    // morphs the location into a generic restaurant (test report 2026-04-30).
    'Keep the SAME number of people, in the same arrangement and roles. Do NOT add new people, do NOT remove anyone present in the source. Do NOT swap one person for another.',
    'Do NOT change clothing, accessories or props held by the subjects unless explicitly told to. Same outfits down to fabric and color.',
    'Do NOT change the location: same walls, same furniture, same objects on the table, same window frames, same wall art. The scene is identical, only the camera viewpoint changes.',
  ];

  const preserveBits: string[] = [];
  if (input.preserveSubjects)
    preserveBits.push('every subject\'s exact face, hair, skin tone, clothing and accessories');
  if (input.preserveSetting)
    preserveBits.push('the exact same setting, decor and background details');
  if (input.preserveLighting)
    preserveBits.push('the same lighting direction, color temperature and mood');
  if (preserveBits.length > 0) {
    parts.push(`Preserve: ${preserveBits.join('; ')}.`);
  }

  parts.push(
    'Think of the source image as a frozen 3D space. Move the virtual camera around that space — do not regenerate the scene, only re-photograph it from the new viewpoint.',
  );

  if (input.hasPoseReference) {
    // Tell the model up-front that pose references override the source's
    // body-language-dependent props. This pairs with the per-ref
    // "POSE-ONLY" directive so the model has the rule reinforced from
    // both sides (global rule + per-ref clause).
    parts.push(
      'A pose reference image is attached (tagged ROLE: POSE-ONLY). It REPLACES the source\'s body language: the subject\'s posture, gaze, hands and expression in the output match the pose reference, not the source. Anything the source showed that no longer fits the new body language (e.g. an outstretched hand holding cash, a phone in hand, a card being passed) is REMOVED from the output — you do not need to be told prop by prop, the new pose dictates physically what stays. The face, outfit, decor, lighting and other characters all keep their source identity.',
    );
  }

  parts.push(
    'No text, no captions, no speech bubbles, no watermark anywhere in the image.',
  );

  if (input.extra && input.extra.trim()) {
    parts.push(`Additional notes (apply them strictly, invent nothing else): ${input.extra.trim()}`);
  }

  return parts.join(' ');
}

/**
 * Build an English instruction for free-form prompt edits. Mirrors the
 * reposition compiler so the editor receives a consistent shape regardless
 * of which mode the user picked.
 *
 * `addElements` lists short labels (e.g. "@Marie", "table de cuisine") the
 * user wants inserted; the model also receives their reference photos via
 * EditImageInput.references so identity stays consistent.
 */
export interface FreeEditInput {
  /** What the user typed verbatim. We keep it as-is + add guardrails. */
  userPrompt: string;
  /** Optional list of catalog labels being added. Used to draft the legend
   *  Nano Banana sees alongside the reference images. */
  addedElementLabels?: string[];
}

export function compileFreeEditInstruction(input: FreeEditInput): string {
  const parts: string[] = [
    'Edit this image according to the instruction below.',
    'Preserve every element that the instruction does not explicitly touch — same subjects, same setting, same lighting, same style.',
  ];

  if (input.addedElementLabels && input.addedElementLabels.length > 0) {
    parts.push(
      `New elements to insert (their reference photos follow this prompt — match them exactly): ${input.addedElementLabels.join(', ')}.`,
    );
  }

  parts.push(`Instruction: ${input.userPrompt.trim()}`);

  parts.push(
    'No text, no captions, no speech bubbles, no watermark anywhere in the image.',
  );

  return parts.join(' ');
}

/**
 * Scratch-mode compiler: the user is generating a brand-new still and wants
 * the model to compose from N reference images + a free-text instruction.
 * No "Edit this image" clause, no "Preserve every element" clause — those
 * sentences are lies when there's no source. Instead we frame the call as a
 * composition task and tell the model explicitly to treat the attached refs
 * as identity / decor anchors.
 *
 * The `referenceLabels` list MUST be in the same order as the images the
 * caller will attach (multimodal Gemini parts[] / OpenAI image[]) — both
 * providers correlate by index.
 */
export interface FreeGenerateInput {
  /** What the user typed verbatim. We keep it as-is + add guardrails. */
  userPrompt: string;
  /** Ordered list of "@Name (kind)" labels for the legend. Same order as
   *  the attached images downstream. */
  referenceLabels?: string[];
  /** Output aspect framing hint. Defaults to 9:16 vertical. */
  aspectRatio?: '9:16' | '16:9' | '1:1';
}

export function compileFreeGenerateInstruction(input: FreeGenerateInput): string {
  const aspect = input.aspectRatio ?? '9:16';
  const parts: string[] = [
    'Generate a NEW cinematic photograph composed from the visual references provided. This is a fresh composition, not an edit of any single image.',
  ];

  if (input.referenceLabels && input.referenceLabels.length > 0) {
    parts.push(
      `Attached reference images in order: ${input.referenceLabels.join(', ')}.`,
    );
    parts.push(
      'Use these references as identity / decor anchors: copy faces, hair, outfits and location details faithfully — do NOT invent alternative looks for the named subjects.',
    );
  }

  const trimmed = input.userPrompt.trim();
  if (trimmed) {
    parts.push(`Instruction: ${trimmed}`);
  } else {
    parts.push(
      'Instruction: Compose the named subjects together in a believable scene matching the look of the attached references.',
    );
  }

  parts.push(
    `Format: ${aspect} portrait cinematic still, hyper-realistic, professional lighting.`,
  );
  parts.push(
    'No text, no captions, no speech bubbles, no watermark anywhere in the image.',
  );

  return parts.join(' ');
}

// ---------------------------------------------------------------------------
// Omni → video prompt denormalization.
//
// Moved out of `data/user/scenes.ts` so both the productive animate
// action and the export pipeline can call it without dragging the data
// layer into helpers.
// ---------------------------------------------------------------------------

/**
 * Strip the ## Cast / ## References sections from an Omni-compiled
 * prompt and substitute every `<<<element_N>>>` / `<<<image_N>>>` token
 * by the character's plain name. Used for video providers that don't
 * speak Omni grammar (Kling v3 / Grok / Seedance / …).
 *
 * Called AFTER translation: translators round-trip <<<...>>> tokens
 * unchanged, so the indices still match the slot map at this point.
 */
export function denormalizeOmniForVideo(
  prompt: string,
  slots: Array<{
    tag: string;
    kind: 'element' | 'image' | 'voice';
    index: number;
    refId: string;
    label: string;
  }>,
): string {
  // Build replacement map: element_N + image_N → character name. Use the
  // 'element' slot label for both since the 'image' label is suffixed with
  // "(réf. visuelle)" which we don't want in a video prompt.
  const tagToName = new Map<string, string>();
  const nameByIndex = new Map<number, string>();
  for (const s of slots) {
    if (s.kind === 'element') {
      tagToName.set(s.tag, s.label);
      nameByIndex.set(s.index, s.label);
    }
  }
  // image_N maps back to the same character via index.
  for (const s of slots) {
    if (s.kind === 'image') {
      const name = nameByIndex.get(s.index);
      if (name) tagToName.set(s.tag, name);
    }
  }

  // 1. Drop Cast + References sections — they're a legend for image gen,
  //    pure noise (and tokens) for video.
  const lines = prompt.split('\n');
  const kept: string[] = [];
  let skipping = false;
  for (const line of lines) {
    if (/^##\s+(Cast|References|R[ée]f[ée]rences)\b/i.test(line)) {
      skipping = true;
      continue;
    }
    if (/^##\s+/.test(line)) skipping = false;
    if (!skipping) kept.push(line);
  }
  let out = kept.join('\n');

  // 2. Substitute every Omni tag by its plain-name counterpart.
  for (const [tag, name] of tagToName) {
    out = out.split(tag).join(name);
  }

  // 3. Belt-and-suspenders: any leftover <<<...>>> placeholders (e.g. a
  //    character that wasn't in the catalog) are wiped — better an unnamed
  //    "them" than a literal "<<<element_3>>>" leaking into the video.
  out = out.replace(/<<<[^>]*>>>/g, 'them');

  // 4. Collapse runs of empty lines created by the section drops.
  return out.replace(/\n{3,}/g, '\n\n').trim();
}
