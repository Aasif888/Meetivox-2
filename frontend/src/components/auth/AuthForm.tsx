'use client';

import { SignIn, SignUp } from '@clerk/nextjs';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { safeAuthReturn } from '@/lib/auth-routing';
import { validMeetingId } from '@/lib/meeting-api';
import { authAppearance } from './clerk-presentation';

function useDestination() {
  const params = useSearchParams();
  const [origin, setOrigin] = useState('');
  useEffect(() => { setOrigin(window.location.origin); }, []);
  return origin ? safeAuthReturn(params.get('redirect_url'), origin) : null;
}

export function AuthForm({ mode }: { mode: 'sign-in' | 'sign-up' }) {
  const destination = useDestination();
  if (!destination) return <p role="status">Loading sign in…</p>;
  const query = `?redirect_url=${encodeURIComponent(destination)}`;
  // Keep the invitation through sign-in, sign-up, and account verification.
  // Explicit validated destinations also override stale dashboard force-redirect settings.
  return mode === 'sign-in'
    ? <SignIn routing="path" path="/sign-in" signUpUrl={`/sign-up${query}`} withSignUp={false} forceRedirectUrl={destination} appearance={authAppearance} />
    : <SignUp routing="path" path="/sign-up" signInUrl={`/sign-in${query}`} forceRedirectUrl={destination} appearance={authAppearance} />;
}

export function AuthReturnLink({ className }: { className: string }) {
  const destination = useDestination();
  const match = destination && /^\/(?:meeting|meet)\/([^/?#]+)\/?$/.exec(destination);
  const meeting = match && validMeetingId(match[1]) ? destination : null;
  return <Link href={meeting || '/'} replace className={className}><ArrowLeft size={16} aria-hidden="true" />{meeting ? 'Back to meeting' : 'Back to home'}</Link>;
}
