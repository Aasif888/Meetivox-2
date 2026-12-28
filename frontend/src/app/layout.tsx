import type { Metadata } from "next";
import { AppProviders } from "@/components/auth/AppProviders";
import AppShell from "@/components/layout/AppShell";
import Footer from "@/components/common/Footer";
import FooterPlacement from "@/components/common/FooterPlacement";
import { publicOrigin } from '@/lib/public-origin';
import "./globals.css";

export const metadata: Metadata = { title: "Meetivox | Private meetings", description: "A small, private meeting pilot for up to six invited people." };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body id="page-top">
        <AppProviders publicOrigin={publicOrigin()}>
        <a href="#main" className="skip-to-content">Skip to content</a>
        <AppShell footer={<FooterPlacement><Footer /></FooterPlacement>}>{children}</AppShell>
        </AppProviders>
      </body>
    </html>
  );
}
