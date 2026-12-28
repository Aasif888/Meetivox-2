import { SignUp } from '@clerk/nextjs';
import { Suspense } from 'react';
import { authAppearance } from '@/components/auth/clerk-presentation';

export const metadata = { title: 'Sign up | Meetivox' };

export default function SignUpPage() {
  return <Suspense fallback={<p role="status">Loading sign up…</p>}>
    <SignUp routing="path" path="/sign-up" signInUrl="/sign-in" fallbackRedirectUrl="/dashboard" appearance={authAppearance} />
  </Suspense>;
}
