import 'server-only';

import { auth } from '@clerk/nextjs/server';
import { createClerkSupabaseClient } from './shared';

/** Create per request; never share one user's Clerk session across requests. */
export async function createClient() {
  const { userId, getToken } = await auth();
  if (!userId) throw new Error('Sign in to Meetivox before accessing data.');
  return createClerkSupabaseClient(getToken);
}
