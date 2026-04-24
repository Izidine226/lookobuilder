/**
 * Domain types for the storyboard feature.
 * Pure data — no UI, no IO. Safe to import anywhere.
 */

export type Id = string;

export interface Character {
  id: Id;
  name: string;
  description: string;
  imageUrl?: string; // reference portrait for Nano Banana Pro consistency
  category?: string; // optional tag — 'Auto' means unset
}

export interface Location {
  id: Id;
  name: string;
  description: string;
  imageUrl?: string; // reference photo of the place
  category?: string;
}

export interface Prop {
  id: Id;
  name: string;
  description: string;
  imageUrl?: string;
  category?: string;
}

/**
 * Director-level context for a shot, written BEFORE generating images.
 * Answers: who is there, what are they doing, how do they relate spatially.
 */
export interface ShotDirection {
  placement: string; // where the characters are positioned
  action: string; // what they are doing
  interaction: string; // how they talk / relate to other characters
  cameraNote: string; // optional framing / camera hint
}

export interface ShotVariant {
  id: Id;
  imageUrl: string;
  createdAt: number;
}

export type ShotStatus = 'draft' | 'generating' | 'ready' | 'error';
export type ShotVideoStatus = 'idle' | 'queued' | 'processing' | 'ready' | 'error';

export interface ShotVideo {
  url: string | null;
  status: ShotVideoStatus;
  provider: string | null;
  jobId: string | null;
  error: string | null;
}

export const emptyShotVideo = (): ShotVideo => ({
  url: null,
  status: 'idle',
  provider: null,
  jobId: null,
  error: null,
});

export interface Shot {
  id: Id;
  order: number;
  dialogue: string; // the line / caption shown under the shot in the final scene
  characterIds: Id[];
  propIds: Id[];
  direction: ShotDirection;
  variantCount: number; // 1..5
  variants: ShotVariant[];
  selectedVariantId: Id | null;
  status: ShotStatus;
  video: ShotVideo;
}

export interface Scene {
  id: Id;
  title: string;
  script: string;
  locationId: Id | null;
  characters: Character[];
  locations: Location[];
  props: Prop[];
  shots: Shot[];
}

export const MIN_VARIANTS = 1;
export const MAX_VARIANTS = 5;

export const emptyDirection = (): ShotDirection => ({
  placement: '',
  action: '',
  interaction: '',
  cameraNote: '',
});
