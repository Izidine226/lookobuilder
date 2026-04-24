'use client';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { Pencil } from 'lucide-react';
import { useState } from 'react';
import type { DirectionPreset } from '../_domain/direction-presets';

interface DirectionPresetPickerProps {
  label: string;
  presets: DirectionPreset[];
  value: string;
  onChange: (next: string) => void;
  /** Placeholder used when the user opens the free-text input. */
  placeholder?: string;
  /** id used for the free-text input (a11y). */
  inputId?: string;
}

/**
 * Visual preset picker for one axis of ShotDirection.
 * - Click an icon → writes its `prompt` into the field.
 * - If current value doesn't match any preset (free text), switches to text mode automatically.
 * - "Affiner" toggle lets the user type custom text at any time.
 */
export function DirectionPresetPicker({
  label,
  presets,
  value,
  onChange,
  placeholder,
  inputId,
}: DirectionPresetPickerProps) {
  const matchedId = presets.find((p) => p.prompt === value)?.id ?? null;
  const hasCustomText = value.length > 0 && matchedId === null;
  const [freeText, setFreeText] = useState(hasCustomText);

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor={inputId}>{label}</Label>
        <button
          type="button"
          onClick={() => setFreeText((v) => !v)}
          className={cn(
            'inline-flex items-center gap-1 text-xs text-muted-foreground transition hover:text-foreground',
            freeText && 'text-foreground',
          )}
        >
          <Pencil className="size-3" />
          {freeText ? 'Presets' : 'Affiner'}
        </button>
      </div>

      {freeText ? (
        <Input
          id={inputId}
          placeholder={placeholder}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      ) : (
        <TooltipProvider delayDuration={300}>
          <div className="flex flex-wrap gap-1.5">
            {presets.map((preset) => {
              const Icon = preset.icon;
              const active = matchedId === preset.id;
              return (
                <Tooltip key={preset.id}>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      size="sm"
                      variant={active ? 'default' : 'outline'}
                      onClick={() =>
                        onChange(active ? '' : preset.prompt)
                      }
                      className={cn(
                        'h-auto flex-col gap-1 px-2.5 py-2',
                        active && 'ring-2 ring-primary/30',
                      )}
                      aria-pressed={active}
                    >
                      <Icon className="size-4" />
                      <span className="text-[10px] font-medium leading-tight">
                        {preset.label}
                      </span>
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom" className="max-w-[220px] text-xs">
                    {preset.prompt}
                  </TooltipContent>
                </Tooltip>
              );
            })}
            {hasCustomText && (
              <div className="flex items-center rounded-md border border-dashed px-2 py-1 text-xs text-muted-foreground">
                Texte libre actif
              </div>
            )}
          </div>
        </TooltipProvider>
      )}
    </div>
  );
}
