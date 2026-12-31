'use client';

import { ClerkProvider } from '@clerk/nextjs';
import { createContext, useContext, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { authLocalization } from './clerk-presentation';
import { meetingSharePath } from '@/lib/meeting-api';

const PublicOrigin = createContext<string | undefined>(undefined);
export function usePublicOrigin() {
  return useContext(PublicOrigin);
}
export function useMeetingShareUrl() {
  const origin = usePublicOrigin();
  return (id: string) => new URL(meetingSharePath(id), origin || window.location.origin).href;
}

// Keep the shared auth provider in the same client graph as useAuth/UserButton.
// Server-side access checks still run in the workspace layout and API routes.
export function AppProviders({ children, publicOrigin }: { children: ReactNode; publicOrigin?: string }) {
  const path=usePathname();
  // The renderer authenticates only with the room-scoped token issued by Egress.
  // Do not load account SDKs/telemetry on a URL containing a recorder credential.
  if(path==='/recording-renderer') return <>{children}</>;
  return <PublicOrigin.Provider value={publicOrigin}><ClerkProvider
    localization={authLocalization}
    signInUrl="/sign-in"
    signUpUrl="/sign-up"
    signInFallbackRedirectUrl="/dashboard"
    signUpFallbackRedirectUrl="/dashboard"
    afterSignOutUrl="/"
  >{children}</ClerkProvider></PublicOrigin.Provider>;
}
