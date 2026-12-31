"use client";

import Image from 'next/image';
import Link from 'next/link';
import { Suspense, type ReactNode } from 'react';
import { AuthReturnLink } from '@/components/auth/AuthForm';
import styles from './AuthShell.module.css';

// Sign-in and sign-up share this minimal shell, including their nested steps.
export default function AuthShell({ children }: { children: ReactNode }) {
  return <div className={styles.page}>
    <header className={styles.header}>
      <Link href="/" aria-label="Meetivox home" className={styles.brand}>
        <Image src="/logo.svg" alt="" width={32} height={32} priority />
        <span>Meetivox</span>
      </Link>
      <Suspense><AuthReturnLink className={styles.back} /></Suspense>
    </header>
    <main id="main" tabIndex={-1} className={styles.main}>
      <div className={styles.form}>{children}</div>
    </main>
  </div>;
}
