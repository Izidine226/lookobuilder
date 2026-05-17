/**
 * Export module — types.
 *
 * The goal: let the user rerun ANY paid action of the app (animate
 * scene, generate image, edit image…) on the platform's web UI instead
 * of going through its paid API. The app prepares an identical set of
 * inputs and exposes them in a UI where each field is one click away
 * from the clipboard.
 *
 * The unit of export is one action × one platform — each combination
 * knows exactly how that platform wants its inputs (field names,
 * formats, ordering, …).
 *
 * SOLID:
 *   - SRP: each adapter does one (action, platform) pair, nothing else.
 *   - OCP: new platforms / new actions plug in via the registry without
 *     touching existing adapters.
 *   - DIP: the UI depends on this interface, not on the concrete
 *     adapters.
 */

/** Business actions the app performs. Add to this union as we export
 *  more features. */
export type ExportActionId =
  | "scene_animate"
  | "scene_image_gen"
  | "shot_animate"
  | "image_edit"
  | "character_describe"
  | "prompt_enhance";

/** Third-party platforms we export to. Add as needed. */
export type ExportPlatformId =
  | "kling"
  | "grok"
  | "gemini-studio"
  | "runway"
  | "sora"
  | "midjourney";

/** A single field in a platform pack. Rendered as one block in the UI
 *  with a copy / download button. */
export type ExportField =
  | {
      id: string;
      label: string;
      kind: "text";
      /** Value formatted exactly as the platform expects. */
      value: string;
      /** Optional hint shown under the field ("Champ 'Description' tout en haut"). */
      targetUI?: string;
    }
  | {
      id: string;
      label: string;
      kind: "image";
      url: string;
      /** Suggested filename when downloading. */
      filename: string;
      targetUI?: string;
    }
  | {
      id: string;
      label: string;
      kind: "number";
      value: number;
      unit?: string;
      targetUI?: string;
    }
  | {
      id: string;
      label: string;
      kind: "select";
      value: string;
      options?: string[];
      targetUI?: string;
    };

/** The packed result for one (action, platform). The UI renders this
 *  generically — every adapter shapes its outputs into this same
 *  envelope. */
export type ExportPack = {
  actionId: ExportActionId;
  platformId: ExportPlatformId;
  platformLabel: string;
  platformUrl: string;
  /** Ordered step-by-step instructions. Markdown allowed. */
  steps: string[];
  fields: ExportField[];
};

/** What every adapter must implement. Generic over the action so the
 *  input type stays specific (a scene_animate adapter takes scene
 *  inputs, not arbitrary). */
export interface ExportAdapter<TInput> {
  readonly actionId: ExportActionId;
  readonly platformId: ExportPlatformId;
  readonly platformLabel: string;
  readonly platformUrl: string;
  /** Whether the env / config makes this adapter usable today. Useful
   *  to hide adapters that need a deep-link we haven't wired yet. */
  isAvailable(): boolean;
  build(input: TInput): Promise<ExportPack>;
}
