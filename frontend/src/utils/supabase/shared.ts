import { createClient as createSupabaseClient } from '@supabase/supabase-js';

export type ClerkTokenGetter = () => Promise<string | null>;

/** Data client only: Clerk owns authentication and session refresh. */
export function createClerkSupabaseClient(getToken: ClerkTokenGetter) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !publishableKey) {
    throw new Error('Supabase data access requires NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.');
  }

  return createSupabaseClient(url, publishableKey, {
    // Resolve on each request; do not capture an expiring token at construction.
    accessToken: async () => {
      const token = await getToken();
      if (!token) throw new Error('Sign in to Meetivox before accessing data.');
      return token;
    },
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}
