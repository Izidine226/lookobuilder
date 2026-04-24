import type { ShotDraft } from './shot-decomposer';
import {
  type Character,
  type Id,
  type Location,
  type Prop,
  type Scene,
  type Shot,
  type ShotDirection,
  type ShotVariant,
  type ShotVideo,
  emptyDirection,
  emptyShotVideo,
} from './types';

/**
 * Pure state transitions for a Scene. No side-effects, no IO.
 * Makes the state deterministic and easy to unit test later.
 */

export type SceneAction =
  | { type: 'setTitle'; title: string }
  | { type: 'setScript'; script: string }
  | { type: 'addCharacter'; character: Character }
  | { type: 'addCharactersBulk'; characters: Character[] }
  | { type: 'updateCharacter'; id: Id; patch: Partial<Omit<Character, 'id'>> }
  | { type: 'removeCharacter'; id: Id }
  | { type: 'addLocation'; location: Location }
  | { type: 'addLocationsBulk'; locations: Location[] }
  | { type: 'updateLocation'; id: Id; patch: Partial<Omit<Location, 'id'>> }
  | { type: 'removeLocation'; id: Id }
  | { type: 'selectLocation'; id: Id | null }
  | { type: 'addProp'; prop: Prop }
  | { type: 'addPropsBulk'; props: Prop[] }
  | { type: 'updateProp'; id: Id; patch: Partial<Omit<Prop, 'id'>> }
  | { type: 'removeProp'; id: Id }
  | { type: 'addShot' }
  | { type: 'replaceShotsFromDrafts'; drafts: ShotDraft[] }
  | { type: 'removeShot'; id: Id }
  | { type: 'updateShotDialogue'; id: Id; dialogue: string }
  | { type: 'toggleShotCharacter'; id: Id; characterId: Id }
  | { type: 'toggleShotProp'; id: Id; propId: Id }
  | { type: 'updateShotDirection'; id: Id; direction: Partial<ShotDirection> }
  | { type: 'setShotVariantCount'; id: Id; count: number }
  | { type: 'setShotStatus'; id: Id; status: Shot['status'] }
  | { type: 'setShotVariants'; id: Id; variants: ShotVariant[] }
  | { type: 'selectShotVariant'; id: Id; variantId: Id | null }
  | { type: 'setShotVideo'; id: Id; video: Partial<ShotVideo> }
  | { type: 'reorderShots'; fromIndex: number; toIndex: number };

export const initialScene = (id: Id): Scene => ({
  id,
  title: '',
  script: '',
  locationId: null,
  characters: [],
  locations: [],
  props: [],
  shots: [],
});

export const newShot = (order: number): Shot => ({
  id: crypto.randomUUID(),
  order,
  dialogue: '',
  characterIds: [],
  propIds: [],
  direction: emptyDirection(),
  variantCount: 3,
  variants: [],
  selectedVariantId: null,
  status: 'draft',
  video: emptyShotVideo(),
});

const mapShot = (
  shots: Shot[],
  id: Id,
  fn: (s: Shot) => Shot,
): Shot[] => shots.map((s) => (s.id === id ? fn(s) : s));

const toggleIn = (list: Id[], id: Id): Id[] =>
  list.includes(id) ? list.filter((x) => x !== id) : [...list, id];

const clampVariantCount = (n: number): number => Math.max(1, Math.min(5, Math.round(n)));

const reindex = (shots: Shot[]): Shot[] =>
  shots.map((s, i) => ({ ...s, order: i + 1 }));

export function sceneReducer(state: Scene, action: SceneAction): Scene {
  switch (action.type) {
    case 'setTitle':
      return { ...state, title: action.title };
    case 'setScript':
      return { ...state, script: action.script };

    case 'addCharacter':
      return { ...state, characters: [...state.characters, action.character] };
    case 'addCharactersBulk':
      return { ...state, characters: [...state.characters, ...action.characters] };
    case 'updateCharacter':
      return {
        ...state,
        characters: state.characters.map((c) =>
          c.id === action.id ? { ...c, ...action.patch } : c,
        ),
      };
    case 'removeCharacter':
      return {
        ...state,
        characters: state.characters.filter((c) => c.id !== action.id),
        shots: state.shots.map((s) => ({
          ...s,
          characterIds: s.characterIds.filter((id) => id !== action.id),
        })),
      };

    case 'addLocation':
      return { ...state, locations: [...state.locations, action.location] };
    case 'addLocationsBulk':
      return { ...state, locations: [...state.locations, ...action.locations] };
    case 'updateLocation':
      return {
        ...state,
        locations: state.locations.map((l) =>
          l.id === action.id ? { ...l, ...action.patch } : l,
        ),
      };
    case 'removeLocation':
      return {
        ...state,
        locations: state.locations.filter((l) => l.id !== action.id),
        locationId: state.locationId === action.id ? null : state.locationId,
      };
    case 'selectLocation':
      return { ...state, locationId: action.id };

    case 'addProp':
      return { ...state, props: [...state.props, action.prop] };
    case 'addPropsBulk':
      return { ...state, props: [...state.props, ...action.props] };
    case 'updateProp':
      return {
        ...state,
        props: state.props.map((p) =>
          p.id === action.id ? { ...p, ...action.patch } : p,
        ),
      };
    case 'removeProp':
      return {
        ...state,
        props: state.props.filter((p) => p.id !== action.id),
        shots: state.shots.map((s) => ({
          ...s,
          propIds: s.propIds.filter((id) => id !== action.id),
        })),
      };

    case 'addShot':
      return { ...state, shots: [...state.shots, newShot(state.shots.length + 1)] };
    case 'replaceShotsFromDrafts': {
      // Hydrate each draft into a full Shot (new id, draft status, default variant count).
      // Clamp references to characters / props that actually exist in the scene.
      const knownCharIds = new Set(state.characters.map((c) => c.id));
      const knownPropIds = new Set(state.props.map((p) => p.id));
      const hydrated = action.drafts.map((d, i) => ({
        ...newShot(i + 1),
        dialogue: d.dialogue,
        characterIds: d.characterIds.filter((id) => knownCharIds.has(id)),
        propIds: d.propIds.filter((id) => knownPropIds.has(id)),
        direction: { ...emptyDirection(), ...d.direction },
      }));
      return { ...state, shots: hydrated };
    }
    case 'removeShot':
      return {
        ...state,
        shots: reindex(state.shots.filter((s) => s.id !== action.id)),
      };

    case 'updateShotDialogue':
      return {
        ...state,
        shots: mapShot(state.shots, action.id, (s) => ({ ...s, dialogue: action.dialogue })),
      };
    case 'toggleShotCharacter':
      return {
        ...state,
        shots: mapShot(state.shots, action.id, (s) => ({
          ...s,
          characterIds: toggleIn(s.characterIds, action.characterId),
        })),
      };
    case 'toggleShotProp':
      return {
        ...state,
        shots: mapShot(state.shots, action.id, (s) => ({
          ...s,
          propIds: toggleIn(s.propIds, action.propId),
        })),
      };
    case 'updateShotDirection':
      return {
        ...state,
        shots: mapShot(state.shots, action.id, (s) => ({
          ...s,
          direction: { ...s.direction, ...action.direction },
        })),
      };
    case 'setShotVariantCount':
      return {
        ...state,
        shots: mapShot(state.shots, action.id, (s) => ({
          ...s,
          variantCount: clampVariantCount(action.count),
        })),
      };
    case 'setShotStatus':
      return {
        ...state,
        shots: mapShot(state.shots, action.id, (s) => ({ ...s, status: action.status })),
      };
    case 'setShotVariants':
      return {
        ...state,
        shots: mapShot(state.shots, action.id, (s) => ({
          ...s,
          variants: action.variants,
          selectedVariantId: action.variants[0]?.id ?? null,
          status: 'ready',
        })),
      };
    case 'selectShotVariant':
      return {
        ...state,
        shots: mapShot(state.shots, action.id, (s) => ({
          ...s,
          selectedVariantId: action.variantId,
        })),
      };
    case 'setShotVideo':
      return {
        ...state,
        shots: mapShot(state.shots, action.id, (s) => ({
          ...s,
          video: { ...s.video, ...action.video },
        })),
      };
    case 'reorderShots': {
      const { fromIndex, toIndex } = action;
      if (
        fromIndex === toIndex ||
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= state.shots.length ||
        toIndex >= state.shots.length
      ) {
        return state;
      }
      const next = [...state.shots];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      return { ...state, shots: reindex(next) };
    }
    default:
      return state;
  }
}
