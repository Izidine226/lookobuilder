import type { ImageGenAuditContext } from './image-generation-logger';

/**
 * Pure domain contract for "edit an existing image with AI".
 *
 * Distinct from SceneImageGenerator (which composes a brand-new keyframe
 * from text + references). The editor takes an EXISTING image and produces
 * a modified variant — repositioning the camera, adding an element, etc. —
 * while preserving identity / style of the source.
 *
 * SOLID:
 *   - SRP : this file only defines the editing contract.
 *   - ISP : separate from generation. A provider that does both implements
 *     both interfaces (Nano Banana Pro happens to do both).
 *   - DIP : the UI / server actions depend on this abstract contract; the
 *     concrete provider lives behind the registry.
 */

/**
 * How an editor should treat a reference image. The model is told
 * EXPLICITLY what to copy from this image and what to ignore — without
 * this typing the model leaks unwanted props / characters / backgrounds
 * from the reference into the output (test report 2026-04-30 §B).
 */
export type EditReferenceRole =
  /** Default — model decides. Same behavior as before this field existed. */
  | 'general'
  /** Body posture, head angle, gaze direction, hands, facial expression.
   *  Decor / clothing / props / other characters are NOT copied. */
  | 'pose'
  /** Face + outfit + hair of the named subject. Decor / pose / lighting
   *  are NOT copied. */
  | 'identity'
  /** Lighting direction, color temperature, mood. Subjects / decor / pose
   *  are NOT copied. */
  | 'lighting'
  /** Framing / composition / aspect of subjects in frame. Subjects'
   *  identity / lighting / pose are NOT copied. */
  | 'composition';

export interface EditImageReference {
  /** Public HTTPS URL or `data:image/...;base64,...` data URL. */
  imageUrl: string;
  /** Short label (e.g. character name) — fed into the legend so the model
   *  knows which numbered ref means what. */
  label: string;
  /** Optional human-readable note ("réf. visuelle", "pose"). */
  description?: string;
  /** What aspect of this image the editor should copy. Drives the typed
   *  copy / don't-copy clause attached to this ref's legend entry.
   *  Defaults to 'general' (model decides). */
  role?: EditReferenceRole;
  /** Origin of the reference image — drives the legend phrasing
   *  ("Person @Marie" vs "Location @Café" vs "Anchor frame Galerie 1").
   *  Distinct from `role`: a location ref still has role='general' but
   *  kind='location'. Defaults are decided by the caller. */
  kind?: 'character' | 'location' | 'gallery';
}

export type EditAspectRatio = '9:16' | '16:9' | '1:1';

export interface EditImageInput {
  /** Source image to edit. Public HTTPS URL or data URL. */
  imageUrl: string;
  /** English natural-language instruction telling the model WHAT to change.
   *  Compiled upstream from either the structured Reposition form or the
   *  user's free-text prompt. */
  instruction: string;
  /** Optional extra images to merge in (e.g. character reference photo when
   *  asked to add @Marie to the frame). */
  references?: EditImageReference[];
  /** Output aspect ratio. Defaults to 9:16 to match the rest of the pipeline. */
  aspectRatio?: EditAspectRatio;
  /** Optional audit context — written to logs/image-generations/ by the provider. */
  auditContext?: ImageGenAuditContext;
}

export interface EditImageOutput {
  /** Edited image as a data URL (data:image/png;base64,...). */
  imageUrl: string;
  /** Provider id, for audit / persistence. */
  provider: string;
  /** Optional debug note (model finishReason, tokens, etc.). */
  notes?: string;
}

export interface ImageEditor {
  readonly id: string;
  readonly label: string;
  edit(input: EditImageInput): Promise<EditImageOutput>;
}
