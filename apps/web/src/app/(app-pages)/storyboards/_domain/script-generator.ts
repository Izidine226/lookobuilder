import type { Character, Location, Prop } from './types';

/**
 * DIP: UI depends on this abstraction, not on a concrete LLM provider.
 * Real implementations (Gemini, OpenAI, Claude…) go behind this interface.
 */
export interface ScriptGenerator {
  generate(input: ScriptGenerateInput): Promise<string>;
}

export interface ScriptGenerateInput {
  /** Optional existing script to rewrite / extend. */
  seed?: string;
  /** Optional free-form instruction ("raccourcis", "tons léger", …). */
  prompt?: string;
  characters: Character[];
  locations: Location[];
  props: Prop[];
  /** Labels the generator must use for mentions (e.g. "Lieu 1", "Personnage 2"). */
  mentionLabels: {
    locations: string[];
    characters: string[];
    props: string[];
  };
}

/**
 * Placeholder generator — produces a deterministic script template that uses
 * the mention syntax. Swap for a real LLM-backed generator later.
 */
export class MockScriptGenerator implements ScriptGenerator {
  async generate(input: ScriptGenerateInput): Promise<string> {
    await new Promise((r) => setTimeout(r, 800));

    const loc = input.mentionLabels.locations[0] ?? 'Lieu 1';
    const c1 = input.mentionLabels.characters[0] ?? 'Personnage 1';
    const c2 = input.mentionLabels.characters[1];
    const obj = input.mentionLabels.props[0];

    const lines: string[] = [];
    lines.push(`Scène — @${loc}`);
    lines.push('');
    lines.push(
      `@${c1} pousse la porte de @${loc}. Elle s'arrête sur le seuil, ${obj ? `@${obj} serré dans la main` : 'hésitante'}.`,
    );
    if (c2) {
      lines.push('');
      lines.push(
        `Au fond de la salle, @${c2} lève les yeux. Un instant de silence.`,
      );
      lines.push('');
      lines.push(`@${c2} — Tu es venue.`);
      lines.push(`@${c1} — Je ne savais pas si tu serais là.`);
    } else {
      lines.push('');
      lines.push(`Elle avance lentement, cherchant quelqu'un du regard.`);
    }
    return lines.join('\n');
  }
}

export const defaultScriptGenerator: ScriptGenerator = new MockScriptGenerator();

/**
 * Regex matching every mention in a script: @Lieu 1 / @Personnage 2 / @Objet 3.
 * Exported so the editor and the (future) prompt builder can agree on the shape.
 */
export const MENTION_REGEX = /@(Lieu|Personnage|Objet)\s+\d+/g;
