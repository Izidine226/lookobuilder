/**
 * Pure domain contract for physical description generation.
 * SOLID: Dependency Inversion — the UI and actions depend on this interface,
 * not on a specific AI implementation.
 */

export interface DescribeCharacterInput {
  imageUrl: string;
  name: string;
  /** Optional hint about gender or age to help the model anchor its description. */
  kind?: 'character' | 'location';
}

export interface DescribeCharacterOutput {
  descriptor: string;
}

export interface CharacterVisualDescriber {
  describe(input: DescribeCharacterInput): Promise<DescribeCharacterOutput>;
}
