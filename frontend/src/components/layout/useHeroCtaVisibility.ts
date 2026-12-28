"use client";
import { useEffect, useState, useRef, type RefObject } from "react";

export function useHeroCtaVisibility(pathname: string, floating: boolean, header: RefObject<HTMLElement | null>) {
  const [visible, setVisible] = useState(false);
  const lastVisible = useRef(false);
  useEffect(() => {
    const nav = header.current;
    if (!nav) return;
    let hero: HTMLElement | null = null;
    let active = lastVisible.current;
    let observers: IntersectionObserver[] = [];
    const update = (next: boolean) => {
      if (!next && document.activeElement?.closest("[data-nav-cta]")) {
        Array.from(nav.querySelectorAll<HTMLElement>(".meetivox-login"))
          .find((element) => element.offsetParent !== null)?.focus();
      }
      active = next;
      lastVisible.current = next;
      if (visibleState !== next) {
        visibleState = next;
        setVisible(next);
      }
    };
    let visibleState = lastVisible.current;
    const rebuild = () => {
      observers.forEach((observer) => observer.disconnect());
      if (!hero || pathname !== "/") { update(pathname !== "/"); return; }
      const target = hero;
      const boundary = nav.getBoundingClientRect().bottom;
      const check = () => {
        const bottom = target.getBoundingClientRect().bottom;
        // A button BELOW the screen never triggers this condition.
        const next = active ? bottom < boundary + 3 : bottom <= boundary - 3;
        if (next !== active) update(next);
      };
      check();
      // Observe both edges of the small hysteresis band; no scroll polling.
      observers = [-3, 3].map((offset) => {
        const observer = new IntersectionObserver(check, {
          rootMargin: `-${Math.max(0, boundary + offset)}px 0px 0px 0px`, threshold: [0, 1],
        });
        observer.observe(target);
        return observer;
      });
    };
    const resize = new ResizeObserver(rebuild);
    resize.observe(nav);
    // The shared navbar may commit before a streamed or newly navigated hero.
    const findHero = () => {
      const nextHero = document.querySelector<HTMLElement>("[data-hero-cta]");
      if (nextHero === hero) return;
      if (hero) resize.unobserve(hero);
      hero = nextHero;
      if (hero) resize.observe(hero);
      rebuild();
    };
    findHero();
    rebuild();
    const content = document.querySelector("main");
    const mutations = new MutationObserver(findHero);
    if (content) mutations.observe(content, { childList: true, subtree: true });
    const onTransitionEnd = (event: TransitionEvent) => {
      if (event.target === nav) rebuild();
    };
    nav.addEventListener("transitionend", onTransitionEnd);
    window.addEventListener("resize", rebuild);
    window.addEventListener("pageshow", rebuild);
    return () => {
      observers.forEach((observer) => observer.disconnect());
      resize.disconnect();
      mutations.disconnect();
      nav.removeEventListener("transitionend", onTransitionEnd);
      window.removeEventListener("resize", rebuild);
      window.removeEventListener("pageshow", rebuild);
    };
  }, [pathname, floating, header]);
  return pathname !== "/" || visible;
}
