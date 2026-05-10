/**
 * Backfill the credit ledger + LiteLLM keys for users who existed BEFORE
 * the credit system was wired into the auth callback.
 *
 * Idempotent: each step checks for prior provisioning and skips if found.
 * Safe to run repeatedly (e.g. weekly) — it won't double-grant or
 * duplicate keys.
 *
 * Usage (from repo root):
 *   pnpm dlx tsx scripts/backfill-credits-and-keys.ts
 *
 * Required env (read from process.env, or pass via dotenv-cli):
 *   - NEXT_PUBLIC_SUPABASE_URL
 *   - SUPABASE_SERVICE_ROLE_KEY
 *   - LITELLM_GATEWAY_URL          (optional — keys provisioning skipped if missing)
 *   - LITELLM_MASTER_KEY           (optional — same)
 *
 * Tip: run `node --env-file=apps/web/.env.local --import tsx scripts/backfill-credits-and-keys.ts`
 *      to load the existing local env without extra deps.
 */

import { createClient } from "@supabase/supabase-js";

const SIGNUP_GRANT_CREDITS = 200;
const SIGNUP_GRANT_TAG = "signup_grant_v1";

type CliFlags = {
  dryRun: boolean;
  skipKeys: boolean;
  skipGrants: boolean;
};

function parseFlags(): CliFlags {
  const args = process.argv.slice(2);
  return {
    dryRun: args.includes("--dry-run"),
    skipKeys: args.includes("--skip-keys"),
    skipGrants: args.includes("--skip-grants"),
  };
}

function getServiceClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url) throw new Error("NEXT_PUBLIC_SUPABASE_URL missing");
  if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY missing");
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

async function ensureSignupGrant(
  supabase: ReturnType<typeof getServiceClient>,
  userId: string,
  dryRun: boolean,
): Promise<"granted" | "already_had" | "dry_run"> {
  const { data: existing, error } = await supabase
    .from("credit_transactions")
    .select("id")
    .eq("user_id", userId)
    .eq("kind", "grant")
    .filter("metadata->>tag", "eq", SIGNUP_GRANT_TAG)
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`grant lookup: ${error.message}`);
  if (existing) return "already_had";
  if (dryRun) return "dry_run";

  const { error: insertErr } = await supabase
    .from("credit_transactions")
    .insert({
      user_id: userId,
      kind: "grant",
      amount_credits: SIGNUP_GRANT_CREDITS,
      description: "Free tier — signup grant (backfilled)",
      metadata: { tag: SIGNUP_GRANT_TAG, source: "backfill" },
    });
  if (insertErr) throw new Error(`grant insert: ${insertErr.message}`);
  return "granted";
}

async function ensureLiteLlmKey(
  supabase: ReturnType<typeof getServiceClient>,
  userId: string,
  dryRun: boolean,
): Promise<"provisioned" | "already_had" | "dry_run" | "skipped_no_gateway"> {
  const gateway = process.env.LITELLM_GATEWAY_URL;
  const master = process.env.LITELLM_MASTER_KEY;
  if (!gateway || !master) return "skipped_no_gateway";

  const { data: existing, error } = await supabase
    .from("user_llm_keys")
    .select("user_id")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw new Error(`key lookup: ${error.message}`);
  if (existing) return "already_had";
  if (dryRun) return "dry_run";

  const alias = `looko-${userId}`;
  const res = await fetch(`${gateway}/key/generate`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${master}`,
    },
    body: JSON.stringify({
      key_alias: alias,
      max_budget: 2.0,
      budget_duration: "30d",
      metadata: { looko_user_id: userId, user_api_key_alias: alias },
    }),
  });
  if (!res.ok) {
    throw new Error(
      `LiteLLM /key/generate ${res.status}: ${await res.text().catch(() => "")}`,
    );
  }
  const payload = (await res.json()) as { key?: string };
  if (!payload.key) throw new Error("LiteLLM returned no key");

  const { error: insertErr } = await supabase
    .from("user_llm_keys")
    .insert({
      user_id: userId,
      litellm_key: payload.key,
      litellm_key_alias: alias,
      monthly_budget_usd: 2.0,
    });
  if (insertErr) throw new Error(`key persist: ${insertErr.message}`);
  return "provisioned";
}

async function main() {
  const flags = parseFlags();
  const supabase = getServiceClient();

  console.log("Listing auth users via admin API…");
  // listUsers() paginates at 50/page by default; we walk the pages.
  const users: { id: string; email?: string }[] = [];
  let page = 1;
  // biome-ignore lint/correctness/noConstantCondition: paginated walk
  while (true) {
    const { data, error } = await supabase.auth.admin.listUsers({
      page,
      perPage: 100,
    });
    if (error) throw new Error(`listUsers page ${page}: ${error.message}`);
    if (!data.users.length) break;
    for (const u of data.users) users.push({ id: u.id, email: u.email });
    if (data.users.length < 100) break;
    page++;
  }
  console.log(`Found ${users.length} users.`);

  let granted = 0;
  let alreadyGranted = 0;
  let provisioned = 0;
  let alreadyKeyed = 0;
  let skippedNoGateway = 0;
  const errors: { user: string; step: string; error: string }[] = [];

  for (const user of users) {
    if (!flags.skipGrants) {
      try {
        const r = await ensureSignupGrant(supabase, user.id, flags.dryRun);
        if (r === "granted") granted++;
        else if (r === "already_had") alreadyGranted++;
      } catch (e) {
        errors.push({
          user: user.email ?? user.id,
          step: "grant",
          error: e instanceof Error ? e.message : String(e),
        });
      }
    }
    if (!flags.skipKeys) {
      try {
        const r = await ensureLiteLlmKey(supabase, user.id, flags.dryRun);
        if (r === "provisioned") provisioned++;
        else if (r === "already_had") alreadyKeyed++;
        else if (r === "skipped_no_gateway") skippedNoGateway++;
      } catch (e) {
        errors.push({
          user: user.email ?? user.id,
          step: "key",
          error: e instanceof Error ? e.message : String(e),
        });
      }
    }
  }

  console.log("\n────── Backfill summary ──────");
  console.log(`Mode:            ${flags.dryRun ? "DRY RUN (no writes)" : "LIVE"}`);
  console.log(`Total users:     ${users.length}`);
  console.log(`Grants inserted: ${granted}`);
  console.log(`Grants skipped:  ${alreadyGranted} (already had one)`);
  console.log(`Keys minted:     ${provisioned}`);
  console.log(`Keys skipped:    ${alreadyKeyed} (already had one)`);
  if (skippedNoGateway > 0) {
    console.log(
      `Gateway off:     ${skippedNoGateway} (LITELLM_GATEWAY_URL/MASTER_KEY missing)`,
    );
  }
  if (errors.length) {
    console.log(`\nErrors (${errors.length}):`);
    for (const err of errors.slice(0, 20)) {
      console.log(`  - ${err.user} / ${err.step}: ${err.error}`);
    }
    if (errors.length > 20) console.log(`  …+${errors.length - 20} more`);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
