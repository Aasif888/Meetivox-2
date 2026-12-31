import type { ReactNode } from 'react';
import Nav from '@/components/layout/Nav';
import Footer from '@/components/common/Footer';

// Marketing chrome is opt-in through this group, never a wrapper around the workspace.
export default function MarketingLayout({ children }: { children: ReactNode }) {
  return <>
    <Nav />
    <main id="main" tabIndex={-1} className="mx-auto min-h-[75vh] max-w-[1160px] px-5 py-10 sm:py-14">{children}</main>
    <Footer />
  </>;
}
