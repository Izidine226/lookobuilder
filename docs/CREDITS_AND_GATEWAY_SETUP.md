# Credits & LiteLLM gateway — setup guide

This document covers what to wire on the **infra side** for the credit
system to work end-to-end. The application code is already in place; you
only need to (1) configure the gateway, (2) set env vars, (3) provision
keys for existing users.

---

## 1. Architecture recap

```
                         ┌──────────────────────────┐
                         │ Supabase                 │
                         │  credit_transactions     │  ← single source of truth
                         │  user_llm_keys           │     (the wallet)
                         └──────────▲───────────────┘
                                    │
              ┌─────────────────────┼─────────────────────┐
              │                     │                     │
       webhook (POST)       direct insert (RPC)     direct insert
   ┌──────────┴────────┐    ┌───────┴─────────┐  ┌───────┴────────┐
   │ LiteLLM gateway   │    │ Inngest workers │  │ Sync actions   │
   │ (spaagl-gateway)  │    │ video / image   │  │ enhance/desc.  │
   │  Gemini text      │    │ Kling / Grok    │  │                │
   │  budget enforce   │    │ hold→commit/    │  │ debit on       │
   │  cost meter       │    │       refund    │  │ success        │
   └───────────────────┘    └─────────────────┘  └────────────────┘
```

LiteLLM is the meter for chat/text models. Our Supabase ledger is the
wallet. They sync via the webhook.

---

## 2. Gateway config (`config.yaml`)

Add to the gateway's `config.yaml` (the file mounted into the
`spaagl-gateway` container):

```yaml
model_list:
  - model_name: gemini-2.5-pro
    litellm_params:
      model: gemini/gemini-2.5-pro
      api_key: os.environ/GEMINI_API_KEY
  - model_name: gemini-2.5-flash
    litellm_params:
      model: gemini/gemini-2.5-flash
      api_key: os.environ/GEMINI_API_KEY
  - model_name: gemini-3-pro
    litellm_params:
      model: gemini/gemini-3-pro
      api_key: os.environ/GEMINI_API_KEY

general_settings:
  master_key: os.environ/LITELLM_MASTER_KEY     # admin token for /key/generate
  database_url: os.environ/DATABASE_URL         # already set in your compose
  alerting: ["webhook"]

litellm_settings:
  success_callback: ["webhook"]
  failure_callback: ["webhook"]
  callback_vars:
    webhook_url: os.environ/LOOKO_WEBHOOK_URL   # https://your-app/api/litellm-webhook
    webhook_headers:
      x-litellm-webhook-secret: os.environ/LITELLM_WEBHOOK_SECRET
```

Add the corresponding env vars to the gateway's `.env`:

```bash
GEMINI_API_KEY=...
LITELLM_MASTER_KEY=sk-master-<random-32-bytes>
LOOKO_WEBHOOK_URL=https://looko.dev/api/litellm-webhook       # or http://host.docker.internal:3000/api/litellm-webhook for local
LITELLM_WEBHOOK_SECRET=<random-32-bytes>
```

Then restart the gateway:

```bash
docker compose restart gateway
```

Sanity check:

```bash
curl http://localhost:4000/health/liveliness
# → {"alive":true}
```

---

## 3. App env vars (`apps/web/.env.local`)

```bash
# Existing
SUPABASE_SERVICE_ROLE_KEY=sb_secret_...
INNGEST_DEV=1

# New: LiteLLM gateway integration
LITELLM_GATEWAY_URL=http://localhost:4000
LITELLM_MASTER_KEY=sk-master-...                  # SAME value as gateway's master_key
LITELLM_WEBHOOK_SECRET=...                        # SAME value as gateway's secret
```

The webhook secret is checked in `app/api/litellm-webhook/route.ts`. A
mismatch returns HTTP 401 — useful to verify the loop end-to-end.

---

## 4. Provision keys for existing users

For new signups, call `ensureLiteLlmKey(userId)` from your auth callback
or first-action middleware. It's idempotent — safe to call repeatedly.

For users who exist BEFORE you wired this, run a one-shot backfill:

```ts
// scripts/backfill-litellm-keys.ts
import { ensureLiteLlmKey } from '@/lib/credits/litellm-keys';
import { getSupabaseServiceClient } from '@/lib/inngest/supabase-service';

const supabase = getSupabaseServiceClient();
const { data: users } = await supabase.auth.admin.listUsers();
for (const u of users.users) {
  try {
    await ensureLiteLlmKey(u.id);
    console.log('OK', u.email);
  } catch (e) {
    console.error('FAIL', u.email, e);
  }
}
```

Run with `npx tsx scripts/backfill-litellm-keys.ts`.

---

## 5. Granting initial credits

Free tier policy (validated): **$2/month auto-renewed via LiteLLM
budget**. That means the LLM-text spend is capped automatically — no
ledger work needed for that.

For **video / image** ops (Kling, Grok, Nano Banana) you still need
credits in the Supabase ledger. Either:

- **Auto-grant on signup**: in your auth callback, run

  ```ts
  import { grantCredits } from '@/lib/credits/credit-service';
  await grantCredits({
    user_id: newUser.id,
    credits: 200,                                 // 200 cr. = $2 selling
    reason: 'Free tier — signup grant',
  });
  ```

- **Manual SQL** (for testing):

  ```sql
  insert into credit_transactions (user_id, kind, amount_credits, description)
  values ('<user-uuid>', 'grant', 500, 'Manual top-up');
  ```

---

## 6. Reading the balance from a server component

```ts
import { getCreditBalance } from '@/lib/credits/credit-service';

export default async function BalancePage() {
  const userId = await getLoggedInUserId();
  const { balance, lifetime_spent, pending_holds } = await getCreditBalance(userId);
  return <div>Solde : {balance.toFixed(2)} crédits ({(balance / 100).toFixed(2)} €)</div>;
}
```

From the client (after the SECURITY DEFINER RPC is in place):

```ts
const { data } = await supabase.rpc('get_credit_balance', {
  p_user_id: user.id,
});
```

---

## 7. Tuning the matrix

- **Markup**: `apps/web/src/lib/credits/markup.ts` → `GLOBAL_MARKUP`
- **Per-operation override**: same file, `PER_OPERATION_MARKUP`
- **Provider USD costs**: `apps/web/src/lib/inngest/pricing.ts`
- **Free tier LLM budget**: `litellm-keys.ts` → `DEFAULT_MONTHLY_BUDGET_USD`

A change to `GLOBAL_MARKUP` only affects FUTURE transactions — historical
rows record the markup that was applied at the time (`markup_applied`
column).

---

## 8. Sanity-check the loop

End-to-end verification once the gateway is running:

```bash
# 1. Provision a key for yourself
npx tsx -e "import('./apps/web/src/lib/credits/litellm-keys.js').then(m => m.ensureLiteLlmKey('<your-user-id>'))"

# 2. Make a chat call through the gateway
curl http://localhost:4000/v1/chat/completions \
  -H "Authorization: Bearer <your-litellm-key>" \
  -H "Content-Type: application/json" \
  -d '{"model":"gemini-2.5-flash","messages":[{"role":"user","content":"hi"}]}'

# 3. Check the webhook fired and ledger updated
psql <supabase-url> -c "select created_at, kind, amount_credits, model from credit_transactions order by created_at desc limit 5;"
```

You should see a `debit` row with the gateway's reported cost.
