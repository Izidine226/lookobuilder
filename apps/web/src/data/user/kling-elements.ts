'use server';

/**
 * Kling Element Library — server actions.
 *
 * Pushes a catalog row (character / location) to the provider's
 * server-side library so future video generations can reference it
 * via `element_list` instead of resending the URL each time. The HTTP
 * call itself lives in the KlingElementUploader provider class —
 * this file only handles auth, validation, and persistence.
 */

import { getElementUploader } from '@/app/(app-pages)/storyboards/_domain/ai-registry';
import { authActionClient } from '@/lib/safe-action';
import { createSupabaseClient } from '@/supabase-clients/server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';

const syncSchema = z.object({
  catalogId: z.string().uuid(),
  catalog: z.enum(['characters', 'locations']),
});

export const syncToKlingLibraryAction = authActionClient
  .schema(syncSchema)
  .action(async ({ parsedInput }) => {
    const supabase = await createSupabaseClient();
    const table = parsedInput.catalog;

    // 1. Load the catalog row — we need its name + image_url to push.
    //    biome-ignore lint/suspicious/noExplicitAny: image_url not yet typed
    const { data: row, error: loadErr } = await (supabase
      .from(table)
      // biome-ignore lint/suspicious/noExplicitAny: image_url + kling cols
      .select('id, name, description, image_url, kling_element_id, series_id' as any)
      .eq('id', parsedInput.catalogId)
      .maybeSingle());
    if (loadErr) throw new Error(loadErr.message);
    if (!row) throw new Error('Entrée catalogue introuvable.');

    // biome-ignore lint/suspicious/noExplicitAny: untyped row
    const r = row as any;
    if (!r.image_url) {
      throw new Error("Pas de photo de référence — impossible d'uploader.");
    }
    if (r.kling_element_id) {
      // Idempotent: already synced. Caller can call unlink first if they
      // want to re-upload.
      return { elementId: String(r.kling_element_id), alreadySynced: true };
    }

    // 2. Push to Kling. The uploader currently throws TBD until the
    //    /v1/elements endpoint spec is wired in.
    const uploader = getElementUploader('kling');
    const result = await uploader.upload({
      imageUrl: r.image_url,
      name: r.name,
      description: r.description ?? undefined,
      kind: parsedInput.catalog === 'characters' ? 'character' : 'location',
    });

    // 3. Persist the returned element_id on the catalog row.
    const { error: updErr } = await supabase
      .from(table)
      // biome-ignore lint/suspicious/noExplicitAny: kling cols not yet typed
      .update({
        kling_element_id: result.elementId,
        kling_element_synced_at: new Date().toISOString(),
      } as any)
      .eq('id', parsedInput.catalogId);
    if (updErr) throw new Error(updErr.message);

    if (r.series_id) {
      revalidatePath(`/projects/${r.series_id}`);
    }

    return { elementId: result.elementId, alreadySynced: false };
  });

export const unlinkFromKlingLibraryAction = authActionClient
  .schema(syncSchema)
  .action(async ({ parsedInput }) => {
    const supabase = await createSupabaseClient();
    const table = parsedInput.catalog;

    // biome-ignore lint/suspicious/noExplicitAny: kling cols not yet typed
    const { data: row } = await (supabase
      .from(table)
      .select('kling_element_id, series_id' as any)
      .eq('id', parsedInput.catalogId)
      .maybeSingle());
    // biome-ignore lint/suspicious/noExplicitAny: untyped row
    const r = row as any;
    const existingId: string | null = r?.kling_element_id
      ? String(r.kling_element_id)
      : null;

    if (existingId) {
      try {
        await getElementUploader('kling').delete?.(existingId);
      } catch (err) {
        // Best-effort — orphan element will be GC'd upstream eventually.
        console.warn('[kling-elements] delete failed:', err);
      }
    }

    const { error: updErr } = await supabase
      .from(table)
      // biome-ignore lint/suspicious/noExplicitAny: kling cols not yet typed
      .update({
        kling_element_id: null,
        kling_element_synced_at: null,
      } as any)
      .eq('id', parsedInput.catalogId);
    if (updErr) throw new Error(updErr.message);

    if (r?.series_id) {
      revalidatePath(`/projects/${r.series_id}`);
    }
    return { ok: true };
  });
