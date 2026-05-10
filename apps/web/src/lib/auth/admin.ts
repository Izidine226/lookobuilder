/**
 * Admin authorisation gate.
 *
 * Two trust paths, OR'd together:
 *   1. `LOOKO_ADMIN_EMAILS` env var — comma-separated allowlist
 *      (simple, lets you onboard the first admin without a SQL UPDATE).
 *   2. `auth.users.app_metadata.role === 'admin'` — Supabase-native.
 *      Only writable via the service role, so users can't grant
 *      themselves admin from the client.
 *
 * Use server-side only. The check uses the SUPABASE-VERIFIED user
 * (`auth.getUser()`), never the unverified session, so a tampered cookie
 * can't bypass it.
 */

import "server-only";

import { createSupabaseClient } from "@/supabase-clients/server";

export class NotAuthorizedError extends Error {
  constructor() {
    super("Accès refusé : réservé aux administrateurs.");
    this.name = "NotAuthorizedError";
  }
}

function envAdminEmails(): Set<string> {
  const raw = process.env.LOOKO_ADMIN_EMAILS ?? "";
  return new Set(
    raw
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  );
}

export async function isAdmin(): Promise<{
  ok: boolean;
  user?: { id: string; email: string | null };
}> {
  const supabase = await createSupabaseClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return { ok: false };

  const email = (data.user.email ?? "").toLowerCase();
  if (envAdminEmails().has(email)) {
    return { ok: true, user: { id: data.user.id, email: data.user.email ?? null } };
  }

  // biome-ignore lint/suspicious/noExplicitAny: Supabase types app_metadata as Json
  const role = (data.user.app_metadata as any)?.role;
  if (role === "admin") {
    return { ok: true, user: { id: data.user.id, email: data.user.email ?? null } };
  }

  return { ok: false, user: { id: data.user.id, email: data.user.email ?? null } };
}

/** Throws NotAuthorizedError if the caller is not an admin. */
export async function requireAdmin(): Promise<{
  id: string;
  email: string | null;
}> {
  const result = await isAdmin();
  if (!result.ok || !result.user) throw new NotAuthorizedError();
  return result.user;
}
