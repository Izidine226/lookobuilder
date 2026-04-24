'use client';

import { Button } from '@/components/ui/button';
import { Wand2 } from 'lucide-react';
import {
  actionPresets,
  cameraPresets,
  interactionPresets,
  placementPresets,
} from '../_domain/direction-presets';
import type { Shot } from '../_domain/types';
import { DirectionPresetPicker } from './DirectionPresetPicker';

interface ShotDirectionPanelProps {
  shot: Shot;
  onDirectionChange: (patch: Partial<Shot['direction']>) => void;
  onAutoFillDirection: () => void;
}

/**
 * Director-direction editor for a single shot.
 * Extracted so it can be reused at scene level (Direction tab) or per-shot.
 */
export function ShotDirectionPanel({
  shot,
  onDirectionChange,
  onAutoFillDirection,
}: ShotDirectionPanelProps) {
  return (
    <div className="space-y-3">
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          Où se trouvent les personnages, ce qu&apos;ils font, comment ils
          interagissent — remplissez avant de générer les variantes.
        </p>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={onAutoFillDirection}
        >
          <Wand2 className="mr-1 size-3.5" /> Auto-remplir
        </Button>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <DirectionPresetPicker
          label="Placement"
          presets={placementPresets}
          value={shot.direction.placement}
          onChange={(v) => onDirectionChange({ placement: v })}
          placeholder="Ex: Marie à droite, dos à la fenêtre"
          inputId={`placement-${shot.id}`}
        />
        <DirectionPresetPicker
          label="Action"
          presets={actionPresets}
          value={shot.direction.action}
          onChange={(v) => onDirectionChange({ action: v })}
          placeholder="Ex: Elle verse son café"
          inputId={`action-${shot.id}`}
        />
        <DirectionPresetPicker
          label="Interaction"
          presets={interactionPresets}
          value={shot.direction.interaction}
          onChange={(v) => onDirectionChange({ interaction: v })}
          placeholder="Ex: Parle doucement à Paul, regard en biais"
          inputId={`interaction-${shot.id}`}
        />
        <DirectionPresetPicker
          label="Caméra / cadrage"
          presets={cameraPresets}
          value={shot.direction.cameraNote}
          onChange={(v) => onDirectionChange({ cameraNote: v })}
          placeholder="Ex: Plan rapproché, légère contre-plongée"
          inputId={`camera-${shot.id}`}
        />
      </div>
    </div>
  );
}
