import { Suspense } from 'react';
import { AuthForm } from '@/components/auth/AuthForm';

export const metadata = { title: 'Sign up | Meetivox' };

export default function SignUpPage() {
  return <Suspense fallback={<p role="status">Loading sign up…</p>}>
    <AuthForm mode="sign-up" />
  </Suspense>;
}
