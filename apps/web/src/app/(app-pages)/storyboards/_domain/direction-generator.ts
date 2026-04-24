import type { Character, Location, Prop, ShotDirection } from './types';

/**
 * Generates "director notes" (placement / action / interaction / camera) for a shot
 * from the raw scene script and its cast. The UI depends on this abstraction so that
 * the underlying LLM (Claude, OpenAI, etc.) can be swapped without touching components.
 */
export interface DirectionGenerator {
  propose(input: ProposeDirectionInput): Promise<ShotDirection>;
}

export interface ProposeDirectionInput {
  script: string;
  dialogue: string;
  characters: Character[];
  props: Prop[];
  location: Location | null;
  priorDirection: ShotDirection;
}

/**
 * Deterministic stub: produces a coherent draft from the inputs without calling an API.
 * Good enough to demo the flow until a real LLM provider is wired in.
 */
export class HeuristicDirectionGenerator implements DirectionGenerator {
  async propose({
    dialogue,
    characters,
    props,
    location,
    priorDirection,
  }: ProposeDirectionInput): Promise<ShotDirection> {
    await new Promise((r) => setTimeout(r, 300));

    const names = characters.map((c) => c.name);
    const who =
      names.length === 0
        ? 'the main subject'
        : names.length === 1
          ? names[0]
          : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;

    const propHint = props.length ? ` with ${props.map((p) => p.name).join(', ')}` : '';
    const placeHint = location ? ` at ${location.name}` : '';

    return {
      placement:
        priorDirection.placement ||
        `${who} framed centrally${placeHint}${propHint}.`.trim(),
      action:
        priorDirection.action ||
        (dialogue
          ? `${who} delivers the line: "${dialogue}".`
          : `${who} performs a subtle action fitting the moment.`),
      interaction:
        priorDirection.interaction ||
        (names.length > 1
          ? `${names[0]} addresses ${names.slice(1).join(', ')}, eye contact sustained.`
          : `Direct look to camera, intimate vibe.`),
      cameraNote: priorDirection.cameraNote || 'Medium close-up, shallow depth of field.',
    };
  }
}

export const defaultDirectionGenerator: DirectionGenerator = new HeuristicDirectionGenerator();
