/**
 * Visual presets for the director-direction axes.
 * Pure data — icon components come from lucide-react, prompts are the English
 * snippets written into ShotDirection and fed to the image generator.
 */
import type { LucideIcon } from 'lucide-react';
import {
  AlignCenter,
  AlignHorizontalJustifyStart,
  AlignHorizontalJustifyEnd,
  ArrowDownToLine,
  ArrowUpFromLine,
  Camera,
  Eye,
  EyeOff,
  Focus,
  Footprints,
  Frame,
  Hand,
  Headphones,
  MessageCircle,
  MinusCircle,
  MoveDiagonal,
  Scan,
  User,
  Users,
  UsersRound,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';

export interface DirectionPreset {
  id: string;
  label: string;
  icon: LucideIcon;
  /** English prompt fragment written into the ShotDirection field. */
  prompt: string;
}

export const placementPresets: DirectionPreset[] = [
  {
    id: 'center',
    label: 'Centré',
    icon: AlignCenter,
    prompt: 'Subject centered in frame.',
  },
  {
    id: 'left',
    label: 'Gauche',
    icon: AlignHorizontalJustifyStart,
    prompt: 'Subject on the left third of the frame.',
  },
  {
    id: 'right',
    label: 'Droite',
    icon: AlignHorizontalJustifyEnd,
    prompt: 'Subject on the right third of the frame.',
  },
  {
    id: 'foreground',
    label: 'Avant-plan',
    icon: ZoomIn,
    prompt: 'Subject in the foreground, background softly blurred.',
  },
  {
    id: 'background',
    label: 'Arrière-plan',
    icon: ZoomOut,
    prompt: 'Subject small in the background, environment dominant.',
  },
  {
    id: 'over-shoulder',
    label: 'Over-shoulder',
    icon: UsersRound,
    prompt: 'Over-the-shoulder framing from a second character.',
  },
];

export const actionPresets: DirectionPreset[] = [
  {
    id: 'still',
    label: 'Immobile',
    icon: MinusCircle,
    prompt: 'Subject still, poised, minimal movement.',
  },
  {
    id: 'walking',
    label: 'Marche',
    icon: Footprints,
    prompt: 'Subject walking naturally through the scene.',
  },
  {
    id: 'speaking',
    label: 'Parle',
    icon: MessageCircle,
    prompt: 'Subject mid-sentence, mouth slightly open, expressive.',
  },
  {
    id: 'looking',
    label: 'Regarde',
    icon: Eye,
    prompt: 'Subject looking intently at something off-frame.',
  },
  {
    id: 'holding',
    label: 'Tient un objet',
    icon: Hand,
    prompt: 'Subject holding and interacting with a key prop.',
  },
  {
    id: 'reacting',
    label: 'Réagit',
    icon: ArrowUpFromLine,
    prompt: 'Subject reacting with a clear facial expression.',
  },
];

export const interactionPresets: DirectionPreset[] = [
  {
    id: 'face-to-face',
    label: 'Face à face',
    icon: Users,
    prompt: 'Characters face to face, engaged in direct exchange.',
  },
  {
    id: 'back-to-back',
    label: 'Dos à dos',
    icon: UsersRound,
    prompt: 'Characters back to back, tension between them.',
  },
  {
    id: 'look-camera',
    label: 'Regard caméra',
    icon: Camera,
    prompt: 'Direct look to camera, breaking the fourth wall, intimate.',
  },
  {
    id: 'look-off',
    label: 'Regard hors champ',
    icon: EyeOff,
    prompt: 'Gaze pointed off-frame, attention elsewhere.',
  },
  {
    id: 'touch',
    label: 'Contact',
    icon: Hand,
    prompt: 'Light physical contact between characters.',
  },
  {
    id: 'alone',
    label: 'Seul',
    icon: User,
    prompt: 'Subject alone in the frame, self-contained moment.',
  },
  {
    id: 'listening',
    label: 'Écoute',
    icon: Headphones,
    prompt: 'Subject listening attentively, reactive posture.',
  },
];

export const cameraPresets: DirectionPreset[] = [
  {
    id: 'wide',
    label: 'Plan large',
    icon: Frame,
    prompt: 'Wide shot, full environment visible.',
  },
  {
    id: 'medium',
    label: 'Plan moyen',
    icon: Scan,
    prompt: 'Medium shot, subject from the waist up.',
  },
  {
    id: 'close-up',
    label: 'Gros plan',
    icon: Focus,
    prompt: 'Close-up on the face, shallow depth of field.',
  },
  {
    id: 'extreme-close',
    label: 'Très gros plan',
    icon: ZoomIn,
    prompt: 'Extreme close-up on eyes or a specific detail.',
  },
  {
    id: 'low-angle',
    label: 'Contre-plongée',
    icon: ArrowUpFromLine,
    prompt: 'Low-angle shot looking up at the subject.',
  },
  {
    id: 'high-angle',
    label: 'Plongée',
    icon: ArrowDownToLine,
    prompt: 'High-angle shot looking down at the subject.',
  },
  {
    id: 'pov',
    label: 'POV',
    icon: Eye,
    prompt: "Subject's point of view, first-person perspective.",
  },
  {
    id: 'dutch',
    label: 'Incliné',
    icon: MoveDiagonal,
    prompt: 'Dutch angle, tilted horizon for unease.',
  },
];
