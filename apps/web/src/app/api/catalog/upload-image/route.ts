/**
 * Authenticated catalog image upload endpoint.
 *
 * POST /api/catalog/upload-image
 *   - Body: multipart/form-data with a single `file` (image/*).
 *   - Stores the file in the `transient-uploads` bucket via the same
 *     helper used everywhere else, returns the public HTTPS URL.
 *
 * Why a Route Handler instead of a Server Action: React's RSC payload
 * decoder enforces a hard ~1M character cap on action arguments and
 * responses. A single resized JPEG (~500 KB base64) fits, but stacking
 * a few of them through actions (refs[], generated image response, …)
 * trips it. Multipart streams are decoded by the runtime, not by the
 * RSC serializer, so they bypass the cap cleanly. Same pattern other
 * frameworks (Remix, SvelteKit) recommend for binary uploads.
 */

import { NextResponse } from "next/server";
import { createSupabaseClient } from "@/supabase-clients/server";
import { ensureHttpsUrl } from "@/data/user/lib/ensure-https-url";

// 25 MB — matches the upper bound of resizeImageToDataUrl outputs with a
// generous safety margin. We refuse early to avoid spending storage IO
// on giant files; the client-side resizer keeps typical uploads under
// 500 KB anyway.
const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

export async function POST(req: Request) {
  const supabase = await createSupabaseClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ error: "invalid form-data" }, { status: 400 });
  }

  const file = form.get("file");
  const hintField = form.get("hint");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "file missing" }, { status: 400 });
  }
  if (!file.type.startsWith("image/")) {
    return NextResponse.json({ error: "not an image" }, { status: 400 });
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return NextResponse.json(
      { error: `file too large (max ${MAX_UPLOAD_BYTES} bytes)` },
      { status: 413 },
    );
  }

  const buf = Buffer.from(await file.arrayBuffer());
  const dataUrl = `data:${file.type};base64,${buf.toString("base64")}`;
  const filenameHint =
    typeof hintField === "string" && hintField.trim()
      ? hintField.trim().slice(0, 40)
      : "catalog-upload";

  try {
    const url = await ensureHttpsUrl(dataUrl, {
      ownerId: user.id,
      filenameHint,
    });
    return NextResponse.json({ url });
  } catch (err) {
    const message = err instanceof Error ? err.message : "upload failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
