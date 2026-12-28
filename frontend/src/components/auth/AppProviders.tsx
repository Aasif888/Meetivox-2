'use client';

import { ClerkProvider } from '@clerk/nextjs';
import type { ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { authLocalization } from './clerk-presentation';

// Keep the shared auth provider in the same client graph as useAuth/UserButton.
// Server-side access checks still run in the workspace layout and API routes.
export function AppProviders({ children }: { children: ReactNode }) {
  const path=usePathname();
  // The renderer authenticates only with the room-scoped token issued by Egress.
  // Do not load account SDKs/telemetry on a URL containing a recorder credential.
  if(path==='/recording-renderer') return <>{children}</>;
  return <ClerkProvider
    localization={authLocalization}
    signInUrl="/sign-in"
    signUpUrl="/sign-up"
    signInFallbackRedirectUrl="/dashboard"
    signUpFallbackRedirectUrl="/dashboard"
    afterSignOutUrl="/"
  >{children}</ClerkProvider>;
}
