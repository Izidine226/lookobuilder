/**
 * Action presets — quick-select beats inserted as lines in the scene's
 * `action` field. The user clicks a preset, the prompt text gets appended.
 *
 * Each preset is a short visual instruction. Generic on purpose — the
 * actor / location / character is filled in by the user's context.
 */
import type { LucideIcon } from 'lucide-react';
import {
  ArrowRight,
  Camera,
  Eye,
  Footprints,
  Hand,
  HeartHandshake,
  MessageCircle,
  MessageSquare,
  Phone,
  Search,
  Smile,
  Volume2,
  Zap,
} from 'lucide-react';

export interface ActionPreset {
  id: string;
  label: string;
  icon: LucideIcon;
  /** Line appended to the scene action field when picked. */
  prompt: string;
}

export const actionPresets: ActionPreset[] = [
  {
    id: 'enter',
    label: 'Entre',
    icon: ArrowRight,
    prompt: 'Le personnage entre dans le cadre.',
  },
  {
    id: 'walk',
    label: 'Marche',
    icon: Footprints,
    prompt: 'Le personnage marche dans le décor.',
  },
  {
    id: 'speak-camera',
    label: 'Parle caméra',
    icon: MessageSquare,
    prompt: 'Le personnage parle directement à la caméra.',
  },
  {
    id: 'speak-other',
    label: 'Parle à l\'autre',
    icon: MessageCircle,
    prompt: 'Le personnage parle à l\'autre personnage présent.',
  },
  {
    id: 'looks',
    label: 'Regarde',
    icon: Eye,
    prompt: 'Le personnage regarde un point précis hors champ.',
  },
  {
    id: 'reacts',
    label: 'Réagit',
    icon: Zap,
    prompt: 'Le personnage réagit avec une expression marquée.',
  },
  {
    id: 'searches',
    label: 'Cherche',
    icon: Search,
    prompt: 'Le personnage cherche quelque chose dans la scène.',
  },
  {
    id: 'smiles',
    label: 'Sourit',
    icon: Smile,
    prompt: 'Le personnage sourit, contenu mais discret.',
  },
  {
    id: 'touches',
    label: 'Touche',
    icon: Hand,
    prompt: 'Le personnage manipule un objet de la scène.',
  },
  {
    id: 'phone',
    label: 'Téléphone',
    icon: Phone,
    prompt: 'Le personnage prend ou consulte son téléphone.',
  },
  {
    id: 'gesture',
    label: 'Geste',
    icon: HeartHandshake,
    prompt: 'Geste d\'interaction physique entre les personnages.',
  },
  {
    id: 'silence',
    label: 'Silence',
    icon: Volume2,
    prompt: 'Silence prolongé, regard ou ambiance qui parle pour lui.',
  },
  {
    id: 'camera-push',
    label: 'Caméra avance',
    icon: Camera,
    prompt: 'La caméra se rapproche lentement du sujet.',
  },
];
