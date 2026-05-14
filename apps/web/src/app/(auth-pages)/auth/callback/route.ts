import { createServerClient } from '@supabase/ssr';
import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { ensureSignupGrant } from '@/lib/credits/credit-service';
import { ensureLiteLlmKey } from '@/lib/credits/litellm-keys';

const SIGNUP_GRANT_CREDITS = 200; // 200 cr. = $2 selling price

export async function GET(request: Request) {
  const requestUrl = new URL(request.url);
  const code = requestUrl.searchParams.get('code');
  const next = requestUrl.searchParams.get('next');

  if (code) {
    const cookieStore = await cookies();
    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
      {
        cookies: {
          getAll() {
            return cookieStore.getAll();
          },
          setAll(cookiesToSet) {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options)
            );
          },
        },
      }
    );

    try {
      // Exchange the code for a session
      await supabase.auth.exchangeCodeForSession(code);
    } catch (error) {
      // Handle error
      console.error('Failed to exchange code for session: ', error);
      // Potentially return an error response here
    }

    // Idempotent provisioning: signup grant + LiteLLM virtual key. Both
    // are best-effort — a failure must not block the auth flow. The user
    // can still log in; the next `holdCredits()` call will surface a
    // clear error if the grant somehow didn't land.
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (user) {
        await ensureSignupGrant({
          user_id: user.id,
          credits: SIGNUP_GRANT_CREDITS,
        }).catch((e) =>
          console.error('[auth-callback] ensureSignupGrant failed:', e),
        );

        // LiteLLM key provisioning is opt-in: if the gateway env is not
        // configured (e.g. local dev without docker compose up), skip
        // silently rather than spam the console on every login.
        if (process.env.LITELLM_MASTER_KEY) {
          await ensureLiteLlmKey(user.id).catch((e) =>
            console.error('[auth-callback] ensureLiteLlmKey failed:', e),
          );
        }
      }
    } catch (provisionErr) {
      console.error('[auth-callback] provisioning step failed:', provisionErr);
    }
  }

  revalidatePath('/', 'layout');

  let redirectTo = new URL('/dashboard', requestUrl.origin);

  if (next) {
    // decode next param
    const decodedNext = decodeURIComponent(next);
    // validate next param
    redirectTo = new URL(decodedNext, requestUrl.origin);
  }

  return NextResponse.redirect(redirectTo);
}
