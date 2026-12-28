"use client";

import { useEffect } from "react";

/** Progressive enhancement: content remains visible without JavaScript or motion support. */
export default function LandingMotion() {
  useEffect(() => {
    const root = document.querySelector(".landing-page");
    if (!root || !window.IntersectionObserver || !Element.prototype.animate) return;
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const animations = new Set<Animation>();
    const seen = new WeakSet<Element>();
    const observer = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (!entry.isIntersecting || seen.has(entry.target)) return;
        seen.add(entry.target);
        observer.unobserve(entry.target);
        if (preference.matches || document.hidden) return;
        const animation = entry.target.animate([
          { opacity: 0, transform: "translateY(24px)" },
          { opacity: 1, transform: "translateY(0)" },
        ], { duration: 620, easing: "cubic-bezier(.22,1,.36,1)", fill: "none" });
        animations.add(animation);
        animation.onfinish = () => animations.delete(animation);
      });
    }, { threshold: 0.06, rootMargin: "0px 0px -24px 0px" });
    root.querySelectorAll("[data-landing-reveal]").forEach(node => observer.observe(node));
    const finish = () => { animations.forEach(animation => animation.finish()); animations.clear(); };
    const onPreference = () => { if (preference.matches) finish(); };
    const onVisibility = () => { if (document.hidden) finish(); };
    preference.addEventListener("change", onPreference);
    document.addEventListener("visibilitychange", onVisibility);
    // Keyboard users should never have to wait for an entrance animation.
    root.addEventListener("focusin", finish);
    return () => {
      observer.disconnect();
      animations.forEach(animation => animation.cancel());
      preference.removeEventListener("change", onPreference);
      document.removeEventListener("visibilitychange", onVisibility);
      root.removeEventListener("focusin", finish);
    };
  }, []);
  return null;
}
