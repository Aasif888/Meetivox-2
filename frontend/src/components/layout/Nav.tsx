"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu, X, ArrowRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useAuth, UserButton } from "@clerk/nextjs";

import { useHeroCtaVisibility } from "./useHeroCtaVisibility";

const links = [
  { label: "Home", href: "/" },
  { label: "Webinars", href: "/#webinars" },
  { label: "How it works", href: "/#how" },
  { label: "Access & privacy", href: "/#privacy" },
];

export default function Nav() {
  const pathname = usePathname();
  const { isLoaded, isSignedIn } = useAuth();
  const authenticated = isLoaded && isSignedIn;
  const [floating, setFloating] = useState(false);
  const [open, setOpen] = useState(false);
  const header = useRef<HTMLElement>(null);
  const heroPassed = useHeroCtaVisibility(pathname, floating, header);
  const showCta = heroPassed && isLoaded && !isSignedIn;
  const ctaMeasure = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let active = false;
    const onScroll = () => {
      // Two thresholds prevent flickering near the top of the page.
      const next = active ? window.scrollY > 24 : window.scrollY > 32;
      if (next !== active) { active = next; setFloating(next); }
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => { setOpen(false); }, [pathname]);
  useEffect(() => {
    const measure = ctaMeasure.current;
    if (!measure) return;
    const update = () => measure.parentElement?.style.setProperty("--cta-width", `${measure.getBoundingClientRect().width}px`);
    const observer = new ResizeObserver(update);
    observer.observe(measure);
    update();
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!open) return;
    const focusableLinks = () => Array.from(panel.current?.querySelectorAll<HTMLAnchorElement>("a[href]") ?? []).filter(link => link.offsetParent !== null && !link.closest("[inert]"));
    focusableLinks()[0]?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      // Clerk's profile controls use a portal with their own keyboard handling.
      if (event.defaultPrevented || !(event.target instanceof Node) || !header.current?.contains(event.target)) return;
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
        menuButton.current?.focus();
      }
      // This is a nonmodal navigation panel. Native Tab order keeps the
      // close button and the rest of the page reachable.
    };
    const onOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !header.current?.contains(event.target)) setOpen(false);
    };
    const desktop = window.matchMedia("(min-width: 1024px)");
    const onResize = () => { if (desktop.matches) setOpen(false); };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onOutside);
    desktop.addEventListener("change", onResize);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onOutside);
      desktop.removeEventListener("change", onResize);
    };
  }, [open]);

  const close = () => setOpen(false);
  const renderLinks = () => links.map(({ label, href }) => (
    <Link key={href} href={href} className="meetivox-nav-link"
      aria-current={!href.includes("#") && pathname === href ? "page" : undefined}
      onClick={close}>{label}</Link>
  ));

  return (
    <div className="h-16">
      <header ref={header} className="meetivox-nav" data-floating={floating}>
        <div className="meetivox-nav-inner mx-auto flex h-full max-w-[1160px] items-center justify-between px-5">
          <Link href="/" aria-label="Meetivox home" onClick={close}
            className="meetivox-brand flex shrink-0 items-center gap-2 rounded-lg text-xl font-bold tracking-tight">
            <Image src="/logo.svg" alt="" width={32} height={32} priority />
            <span>Meetivox</span>
          </Link>
          <nav aria-label="Main" className="meetivox-desktop-nav hidden items-center lg:flex">
            <div className="meetivox-nav-links flex items-center">{renderLinks()}</div>
            <div className="meetivox-nav-actions flex items-center">
              {authenticated ? <div className="meetivox-account-actions"><Link href="/dashboard" className="meetivox-login" data-marketing-action="secondary">Dashboard</Link><UserButton /></div> : <Link href="/sign-in" className="meetivox-login" data-marketing-action="secondary">Log in</Link>}
              <div className="meetivox-cta-slot" data-visible={showCta} data-nav-cta aria-hidden={!showCta} inert={!showCta}>
                <div ref={ctaMeasure} className="meetivox-cta-measure">
                  <Link href="/sign-up" tabIndex={showCta ? undefined : -1} className="meetivox-start" data-marketing-action="primary">Get started<ArrowRight size={15} aria-hidden="true" /></Link>
                </div>
              </div>
            </div>
          </nav>
          <div className="flex items-center gap-2 lg:hidden">
          {authenticated && <UserButton />}
          <button ref={menuButton} type="button" className="meetivox-menu-button lg:hidden"
            aria-expanded={open} aria-controls="mobile-nav" aria-label={open ? "Close menu" : "Open menu"}
            onClick={() => setOpen((value) => !value)}>
            {open ? <X size={21} aria-hidden="true" /> : <Menu size={21} aria-hidden="true" />}
          </button>
          </div>
        </div>
        <nav ref={panel} id="mobile-nav" aria-label="Mobile" hidden={!open} className="meetivox-mobile-panel lg:hidden">
          {renderLinks()}
          <div className="meetivox-mobile-actions">
            <Link href={authenticated ? "/dashboard" : "/sign-in"} onClick={close} className="meetivox-login" data-marketing-action="secondary">{authenticated ? "Your dashboard" : "Log in"}</Link>
            <div hidden={!showCta} data-nav-cta>
              <Link href="/sign-up" onClick={close} className="meetivox-start" data-marketing-action="primary">Get started<ArrowRight size={15} aria-hidden="true" /></Link>
            </div>
          </div>
        </nav>
      </header>
    </div>
  );
}
