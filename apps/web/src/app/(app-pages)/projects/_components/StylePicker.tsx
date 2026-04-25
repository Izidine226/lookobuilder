'use client';

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { updateProjectStyleAction } from '@/data/user/scenes';
import { Palette } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { toast } from 'sonner';
import { stylePresets } from '../_domain/style-presets';

/**
 * Project-level style picker. Persists immediately on change.
 * The selected style flows into every scene's "Enrichir au style" button.
 */
export function StylePicker({
  projectId,
  initialStyle,
}: {
  projectId: string;
  initialStyle: string;
}) {
  const router = useRouter();
  const [style, setStyle] = useState(initialStyle);
  const [isPending, startTransition] = useTransition();

  const onChange = (next: string) => {
    setStyle(next);
    startTransition(async () => {
      const res = await updateProjectStyleAction({
        projectId,
        style: next,
      });
      if (res?.serverError) {
        toast.error(res.serverError);
        return;
      }
      toast.success('Style mis à jour');
      router.refresh();
    });
  };

  const current = stylePresets.find((s) => s.id === style) ?? stylePresets[0];

  return (
    <div className="flex items-center gap-2">
      <Palette className="size-4 text-muted-foreground" />
      <Select value={style} onValueChange={onChange} disabled={isPending}>
        <SelectTrigger className="h-9 w-[220px]">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {stylePresets.map((s) => (
            <SelectItem key={s.id} value={s.id}>
              <div className="flex flex-col">
                <span className="text-sm font-medium">{s.label}</span>
                <span className="text-[11px] text-muted-foreground">
                  {s.tagline}
                </span>
              </div>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {current.tagline && (
        <span className="hidden text-[11px] text-muted-foreground md:inline">
          {current.tagline}
        </span>
      )}
    </div>
  );
}
