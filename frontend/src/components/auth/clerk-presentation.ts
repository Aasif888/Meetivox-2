import type { ComponentProps } from 'react';
import type { ClerkProvider, SignIn } from '@clerk/nextjs';

// Override only the entry copy. Clerk retains verification, recovery and errors.
export const authLocalization: ComponentProps<typeof ClerkProvider>['localization'] = {
  signIn: { start: {
    title: 'Welcome back', titleCombined: 'Welcome back',
    subtitle: 'Sign in to your Meetivox account.', subtitleCombined: 'Sign in to your Meetivox account.',
    actionText: "Don't have an account?", actionLink: 'Sign up',
  } },
  signUp: { start: {
    title: 'Create your account', titleCombined: 'Create your account',
    subtitle: 'Get started with Meetivox.', subtitleCombined: 'Get started with Meetivox.',
    actionText: 'Already have an account?', actionLink: 'Log in',
  } },
};

// Supported Clerk appearance slots, never generated CSS class selectors.
export const authAppearance: ComponentProps<typeof SignIn>['appearance'] = {
  variables: {
    colorPrimary: '#4338ca', colorBackground: '#ffffff',
    fontFamily: 'Arial, Helvetica, sans-serif', fontSize: '15px', borderRadius: '10px',
  },
  elements: {
    rootBox: { width: '100%' },
    cardBox: { width: '100%', border: '1px solid #e4e4e7', borderRadius: '20px',
      boxShadow: '0 8px 32px rgb(20 22 28 / 6%), 0 1px 3px rgb(20 22 28 / 3%)' },
    card: { padding: 'clamp(24px, 5vw, 32px)', gap: '24px', boxShadow: 'none', background: '#fff' },
    headerTitle: { fontSize: '28px', lineHeight: '1.25', fontWeight: 600, color: '#14161c' },
    headerSubtitle: { fontSize: '15px', lineHeight: '1.6', color: '#565764' },
    formFieldInput: { minHeight: '44px', fontSize: '16px', '&:focus-visible': { outline: '3px solid #4338ca', outlineOffset: '2px' } },
    formButtonPrimary: { minHeight: '44px', fontSize: '15px', fontWeight: 600 },
    socialButtonsBlockButton: { minHeight: '44px', fontSize: '15px' },
    footer: { background: '#fff' },
    footerAction: { justifyContent: 'center', flexWrap: 'wrap', gap: '4px' },
    footerActionLink: { color: '#4338ca', fontWeight: 500 },
  },
};
