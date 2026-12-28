import localFont from 'next/font/local';

// One proportional variable font, self-hosted by Next.js for workspace routes.
export const workspaceFont = localFont({
  src: '../../fonts/geist-latin.woff2',
  weight: '100 900',
  style: 'normal',
  display: 'swap',
  variable: '--font-workspace',
});
