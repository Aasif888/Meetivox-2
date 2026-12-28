"use client";

import { useAuth } from '@clerk/nextjs';
import { useMemo } from 'react';
import { createClerkSupabaseClient, type ClerkTokenGetter } from './shared';

// Pass Clerk's getToken, not a token string or a Supabase cookie store.
export function createClient(getToken: ClerkTokenGetter) {
  return createClerkSupabaseClient(getToken);
}

/** null while Clerk is loading or signed out; never falls back to anonymous data access. */
export function useSupabaseClient() {
  const { getToken, isLoaded, isSignedIn } = useAuth();
  return useMemo(() => isLoaded && isSignedIn ? createClient(getToken) : null,
    [getToken, isLoaded, isSignedIn]);
}
