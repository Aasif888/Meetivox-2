import type { ReactNode } from "react";
// AppShell excludes the footer from authentication and application routes.
// Every public page receives the same complete navigation.
export default function FooterPlacement({ children }: { children: ReactNode }) {
  return children;
}
