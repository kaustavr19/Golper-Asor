import type { SupabaseClient } from "@supabase/supabase-js";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim();
const supabasePublishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim();

export const supabaseConfigured = Boolean(supabaseUrl && supabasePublishableKey);

let clientPromise: Promise<SupabaseClient> | null = null;

/**
 * The listener count is a nicety, so the Supabase library (a large share of
 * the app's JavaScript) loads after the page is up rather than with it.
 */
export function getSupabase(): Promise<SupabaseClient> | null {
  if (!supabaseConfigured) return null;
  clientPromise ??= new Promise<void>((resolve) => {
    const idle = (window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback;
    if (idle) idle(() => resolve(), { timeout: 4000 });
    else window.setTimeout(resolve, 1500);
  })
    .then(() => import("@supabase/supabase-js"))
    .then(({ createClient }) => createClient(supabaseUrl!, supabasePublishableKey!, { auth: { persistSession: false } }));
  return clientPromise;
}
