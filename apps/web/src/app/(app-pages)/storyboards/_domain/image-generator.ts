import type { Character, Location, Prop, ShotDirection, ShotVariant } from './types';

/**
 * DIP: UI depends on this abstraction, not a concrete provider.
 * Swap the implementation (Replicate / OpenAI / fal.ai / ...) without touching the UI.
 */
export interface ImageGenerator {
  generate(input: GenerateInput): Promise<ShotVariant[]>;
}

export interface GenerateInput {
  count: number;
  script: string;
  dialogue: string;
  direction: ShotDirection;
  characters: Character[];
  props: Prop[];
  location: Location | null;
}

/**
 * Placeholder generator: returns deterministic picsum images.
 * Replace with a real provider once the backend is wired.
 */
export class MockImageGenerator implements ImageGenerator {
  async generate({ count }: GenerateInput): Promise<ShotVariant[]> {
    await new Promise((r) => setTimeout(r, 600));
    const now = Date.now();
    return Array.from({ length: count }, (_, i) => {
      const seed = `${now}-${i}-${Math.random().toString(36).slice(2, 8)}`;
      return {
        id: seed,
        imageUrl: `https://picsum.photos/seed/${seed}/640/800`,
        createdAt: now,
      };
    });
  }
}

export const defaultImageGenerator: ImageGenerator = new MockImageGenerator();
