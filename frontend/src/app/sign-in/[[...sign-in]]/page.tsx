import { Suspense } from 'react';
import { AuthForm } from '@/components/auth/AuthForm';

export const metadata = { title: 'Sign in | Meetivox' };

export default function SignInPage() {
  return <Suspense fallback={<p role="status">Loading sign in…</p>}>
    <AuthForm mode="sign-in" />
  </Suspense>;
}
