/**
 * Cinematic shot type presets — what kind of frame is filmed.
 *
 * These are the visual grammar of cinema. The user selects text in the
 * action / dialogue editor, clicks a preset, and a tag like [Gros plan]
 * is inserted at the start of the selection so downstream tools (LLM
 * sequencer, video generator) know how to frame that beat.
 *
 * Pure data. The `tag` is the human-readable label; the `prompt` is what
 * gets fed into the LLM as a framing hint.
 */
import type { LucideIcon } from 'lucide-react';
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Box,
  Camera,
  Eye,
  Focus,
  Frame,
  MoveDiagonal,
  Plane,
  Scan,
  User,
  Users,
  UsersRound,
  ZoomIn,
} from 'lucide-react';

export interface ShotPlanPreset {
  id: string;
  /** Tag inserted in the textarea, kept short to stay readable inline. */
  tag: string;
  /** UI label shown on the chip button. */
  label: string;
  icon: LucideIcon;
  /** Industry abbreviation (ECU, CU, MS…) — shown as muted hint. */
  abbr: string;
  /** English description fed to the LLM / video generator. */
  prompt: string;
}

export const shotPlanPresets: ShotPlanPreset[] = [
  {
    id: 'extreme-close-up',
    tag: 'TGP',
    label: 'Très gros plan',
    abbr: 'ECU',
    icon: ZoomIn,
    prompt: 'Extreme close-up on a single feature (eyes, lips, hands).',
  },
  {
    id: 'close-up',
    tag: 'GP',
    label: 'Gros plan',
    abbr: 'CU',
    icon: Focus,
    prompt: 'Close-up on the face, fills the frame, intimate.',
  },
  {
    id: 'medium-close-up',
    tag: 'PR',
    label: 'Plan rapproché',
    abbr: 'MCU',
    icon: User,
    prompt: 'Medium close-up, head and shoulders, conversational.',
  },
  {
    id: 'medium-shot',
    tag: 'PM',
    label: 'Plan moyen',
    abbr: 'MS',
    icon: Scan,
    prompt: 'Medium shot, subject from waist up.',
  },
  {
    id: 'american-shot',
    tag: 'PA',
    label: 'Plan américain',
    abbr: 'MLS',
    icon: Users,
    prompt: 'American / cowboy shot, knees up.',
  },
  {
    id: 'wide-shot',
    tag: 'PL',
    label: 'Plan large',
    abbr: 'WS',
    icon: Frame,
    prompt: 'Wide shot, full body in environment.',
  },
  {
    id: 'extreme-wide-shot',
    tag: 'TPL',
    label: 'Plan très large',
    abbr: 'EWS',
    icon: Plane,
    prompt: 'Extreme wide shot, environment dominates the figure.',
  },
  {
    id: 'two-shot',
    tag: '2P',
    label: 'Plan à deux',
    abbr: 'TS',
    icon: UsersRound,
    prompt: 'Two-shot framing two characters at the same depth.',
  },
  {
    id: 'over-shoulder',
    tag: 'OTS',
    label: 'Sur l\'épaule',
    abbr: 'OTS',
    icon: UsersRound,
    prompt: 'Over-the-shoulder, partial silhouette in foreground.',
  },
  {
    id: 'pov',
    tag: 'POV',
    label: 'POV',
    abbr: 'POV',
    icon: Eye,
    prompt: 'Point of view, what the character literally sees.',
  },
  {
    id: 'low-angle',
    tag: 'CP',
    label: 'Contre-plongée',
    abbr: 'LA',
    icon: ArrowUpFromLine,
    prompt: 'Low-angle shot looking up, makes subject dominant.',
  },
  {
    id: 'high-angle',
    tag: 'PG',
    label: 'Plongée',
    abbr: 'HA',
    icon: ArrowDownToLine,
    prompt: 'High-angle shot looking down, makes subject vulnerable.',
  },
  {
    id: 'dutch',
    tag: 'INC',
    label: 'Incliné',
    abbr: 'DA',
    icon: MoveDiagonal,
    prompt: 'Dutch angle, tilted horizon, unease.',
  },
  {
    id: 'insert',
    tag: 'INS',
    label: 'Insert objet',
    abbr: 'INS',
    icon: Box,
    prompt: 'Insert shot, isolated detail of an object or hand.',
  },
  {
    id: 'aerial',
    tag: 'AER',
    label: 'Aérien',
    abbr: 'AER',
    icon: Plane,
    prompt: 'Aerial / drone shot, top-down or sweeping wide.',
  },
  {
    id: 'tracking',
    tag: 'TRV',
    label: 'Travelling',
    abbr: 'TRK',
    icon: Camera,
    prompt: 'Tracking / dolly shot, camera follows the subject.',
  },
];

export const shotPlanByTag = (tag: string): ShotPlanPreset | undefined =>
  shotPlanPresets.find((s) => s.tag === tag);

/** Regex matching all known tags inline, e.g. "[GP]" or "[OTS]". */
export const SHOT_TAG_REGEX = /\[(TGP|GP|PR|PM|PA|PL|TPL|2P|OTS|POV|CP|PG|INC|INS|AER|TRV)\]/g;
