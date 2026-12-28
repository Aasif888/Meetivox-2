import { SignIn } from '@clerk/nextjs';
import { Suspense } from 'react';
import { authAppearance } from '@/components/auth/clerk-presentation';

export const metadata = { title: 'Sign in | Meetivox' };

export default function SignInPage() {
  return <Suspense fallback={<p role="status">Loading sign in…</p>}>
    <SignIn routing="path" path="/sign-in" signUpUrl="/sign-up" withSignUp={false} fallbackRedirectUrl="/dashboard" appearance={authAppearance} />
  </Suspense>;
}
