/**
 * Prompt Builder — pure domain types.
 * No UI, no IO. Safe to import from client or server.
 */

export type Id = string;

/** A reusable visual reference uploaded by the user (image). */
export interface PromptAsset {
  id: Id;
  name: string;
  category: string; // "Auto" means unset
  imageUrl: string | null;
  description: string;
}

/** A structured character card, optionally pointing at one asset image. */
export interface PromptCharacter {
  id: Id;
  name: string;
  traits: string;
  outfit: string;
  voice: string;
  description: string;
  imageAssetId: Id | null;
}

/**
 * A scene composition. Agnostic representation — exporters render it into a
 * provider-specific prompt (Kling Omni, Runway, etc.).
 */
export interface PromptScene {
  id: Id;
  title: string;
  content: SceneContent;
}

export interface SceneContent {
  subjectCharacterIds: Id[];
  action: string;
  camera: string;
  mood: string;
  styleNotes: string;
  extraAssetIds: Id[];
}

export const emptySceneContent = (): SceneContent => ({
  subjectCharacterIds: [],
  action: '',
  camera: '',
  mood: '',
  styleNotes: '',
  extraAssetIds: [],
});
