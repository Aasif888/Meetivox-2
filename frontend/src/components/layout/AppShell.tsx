"use client";

import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { ArrowLeft } from 'lucide-react';
import Nav from './Nav';
import { isAuthPath } from '@/lib/auth-routing';
import { isApplicationPath } from '@/lib/application-routes';
import styles from './AuthShell.module.css';

// One shared provider lives above this shell. All nested auth steps use the
// minimal layout; ordinary pages retain the original navigation and footer.
export default function AppShell({ children, footer }: { children: ReactNode; footer: ReactNode }) {
  const pathname = usePathname();
  const authPage = isAuthPath(pathname);
  if (isApplicationPath(pathname)) return <>{children}</>;
  if (authPage) return <div className={styles.page}>
    <header className={styles.header}>
      <Link href="/" aria-label="Meetivox home" className={styles.brand}>
        <Image src="/logo.svg" alt="" width={32} height={32} priority />
        <span>Meetivox</span>
      </Link>
      <Link href="/" className={styles.back}><ArrowLeft size={16} aria-hidden="true" />Back to home</Link>
    </header>
    <main id="main" tabIndex={-1} className={styles.main}>
      <div className={styles.form}>{children}</div>
    </main>
  </div>;
  return <>
    <Nav />
    <main id="main" tabIndex={-1} className="mx-auto min-h-[75vh] max-w-[1160px] px-5 py-10 sm:py-14">{children}</main>
    {footer}
  </>;
}
