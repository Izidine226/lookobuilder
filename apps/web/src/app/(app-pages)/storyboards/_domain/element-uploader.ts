/**
 * Server-side asset library — pure domain contract.
 *
 * Some video providers (Kling Omni, eventually Runway / Pika if/when
 * they ship the same primitive) accept references either as raw URLs
 * (one-shot, re-sent every call) OR as IDs that point to assets the
 * provider has already cached. The cached path delivers more stable
 * identity across many generations and saves bandwidth on every animate.
 *
 * SOLID:
 *   - SRP: this file ONLY defines the upload contract.
 *   - LSP: every adapter must accept ElementUploadInput as the superset.
 *   - DIP: callers depend on this abstract interface, not on a specific
 *     SaaS API. Tests substitute an in-memory uploader.
 */

export type ElementKind = 'character' | 'location' | 'prop';

export interface ElementUploadInput {
  /** Public URL or base64 of the reference photo (the catalog entry). */
  imageUrl: string;
  /** Catalog name — surfaced to the user inside the Kling library UI. */
  name: string;
  /** Free-form description. Some providers index it for search. */
  description?: string;
  /** Helps the provider pick the right element type (multi-image vs
   *  video-character, in Kling's taxonomy). */
  kind: ElementKind;
}

export interface ElementUploadResult {
  /** Provider-side identifier — opaque, persisted on the catalog row. */
  elementId: string;
  /** Vendor name for audit / migration (e.g. 'kling'). */
  provider: string;
}

export interface VideoElementUploader {
  readonly id: string;
  readonly label: string;
  isConfigured(): boolean;
  /** Push a catalog entry to the provider library. Returns the new
   *  element_id; caller persists it on the row. */
  upload(input: ElementUploadInput): Promise<ElementUploadResult>;
  /** Best-effort delete. Failures should NOT block unlinking the row
   *  locally — the orphan element gets garbage-collected on the
   *  provider side eventually. */
  delete?(elementId: string): Promise<void>;
}
