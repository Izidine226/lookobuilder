import type { PromptAsset, PromptCharacter, SceneContent } from './types';

/**
 * An exporter takes the agnostic scene state + resolved references and produces
 * a provider-specific prompt. Adding a new target (Runway, Pika, ...) means
 * implementing this interface — nothing else in the UI needs to change.
 */
export interface PromptExporter {
  /** Short identifier, e.g. "kling". */
  readonly id: string;
  /** Human label, e.g. "Kling Omni". */
  readonly label: string;
  export(input: ExportInput): ExportResult;
}

export interface ExportInput {
  content: SceneContent;
  characters: PromptCharacter[]; // full list; exporter resolves by subjectCharacterIds
  assets: PromptAsset[]; // full list; exporter resolves by extraAssetIds + character images
}

export interface ExportResult {
  /** Final prompt text, ready to copy/paste. */
  prompt: string;
  /** Ordered list of slots the exporter allocated (for UI display / debug). */
  slots: ExportSlot[];
  /** Optional structured payload an API caller could ship directly. */
  payload?: Record<string, unknown>;
}

export interface ExportSlot {
  tag: string; // e.g. "<<<element_1>>>"
  kind: 'element' | 'image' | 'voice';
  index: number;
  refId: string;
  label: string; // human-readable, e.g. character name
}

// ---------------------------------------------------------------------------
// Kling Omni exporter — the reference implementation.
// ---------------------------------------------------------------------------

/**
 * Numbers every subject character as <<<element_N>>> and every extra asset as
 * <<<image_M>>>. Voice placeholders are emitted only for characters that carry
 * a non-empty `voice` note. The compiler stays tolerant: missing action just
 * renders an empty prompt body.
 */
export class KlingOmniExporter implements PromptExporter {
  readonly id = 'kling';
  readonly label = 'Kling Omni';

  export({ content, characters, assets }: ExportInput): ExportResult {
    const charById = new Map(characters.map((c) => [c.id, c]));
    const assetById = new Map(assets.map((a) => [a.id, a]));

    const slots: ExportSlot[] = [];

    // Allocate element slots for each subject character (preserving order).
    const elementTags: string[] = [];
    const voiceTags: string[] = [];
    content.subjectCharacterIds.forEach((cid, i) => {
      const c = charById.get(cid);
      if (!c) return;
      const n = i + 1;
      const tag = `<<<element_${n}>>>`;
      elementTags.push(tag);
      slots.push({
        tag,
        kind: 'element',
        index: n,
        refId: c.id,
        label: c.name,
      });
      if (c.voice.trim().length > 0) {
        const vTag = `<<<voice_${n}>>>`;
        voiceTags.push(vTag);
        slots.push({
          tag: vTag,
          kind: 'voice',
          index: n,
          refId: c.id,
          label: `${c.name} (${c.voice})`,
        });
      }
    });

    // Allocate image slots for extra reference assets.
    const imageTags: string[] = [];
    content.extraAssetIds.forEach((aid, i) => {
      const a = assetById.get(aid);
      if (!a) return;
      const n = i + 1;
      const tag = `<<<image_${n}>>>`;
      imageTags.push(tag);
      slots.push({
        tag,
        kind: 'image',
        index: n,
        refId: a.id,
        label: a.name,
      });
    });

    const subject = joinSubjects(elementTags);
    const action = content.action.trim();
    const body = subject && action ? `${subject} ${action}` : subject || action;

    const parts: string[] = [];
    if (body) parts.push(body);
    if (content.camera.trim()) parts.push(content.camera.trim());
    if (content.mood.trim()) parts.push(`${content.mood.trim()} mood`);
    if (content.styleNotes.trim()) parts.push(content.styleNotes.trim());
    if (imageTags.length > 0) parts.push(`references: ${imageTags.join(', ')}`);
    if (voiceTags.length > 0) parts.push(`voices: ${voiceTags.join(', ')}`);

    const prompt = parts.join(', ');

    return {
      prompt,
      slots,
      payload: {
        target: this.id,
        element_list: slots
          .filter((s) => s.kind === 'element')
          .map((s) => ({ tag: s.tag, character_id: s.refId })),
        image_list: slots
          .filter((s) => s.kind === 'image')
          .map((s) => ({ tag: s.tag, asset_id: s.refId })),
        voice_list: slots
          .filter((s) => s.kind === 'voice')
          .map((s) => ({ tag: s.tag, character_id: s.refId })),
      },
    };
  }
}

function joinSubjects(tags: string[]): string {
  if (tags.length === 0) return '';
  if (tags.length === 1) return tags[0];
  return `${tags.slice(0, -1).join(', ')} and ${tags.at(-1)}`;
}

export const defaultExporter: PromptExporter = new KlingOmniExporter();
