"use client";

import { useEffect, useRef } from "react";

// All drawing values are CSS pixels; device scaling is handled only in resize().
const SETTINGS = {
  desktopSpacing: 24, mobileSpacing: 34, radius: 190,
  restingOpacity: 0.09, hoverOpacity: 0.29, displacement: 7,
  textClearance: 12, textFade: 24,
};

export default function LandingCanvas() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    const motion = matchMedia("(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)");
    const reading = document.querySelector("[data-hero-reading]");
    // Text ranges follow each rendered line, including wrapping on small screens.
    // Keep the space between copy blocks available for the background pattern.
    const textRanges: Range[] = [];
    if (reading) {
      const walker = document.createTreeWalker(reading, NodeFilter.SHOW_TEXT);
      let node: Node | null;
      while ((node = walker.nextNode())) {
        if (!node.textContent?.trim()) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        textRanges.push(range);
      }
    }
    const controls = Array.from(reading?.querySelectorAll("a, button") ?? []);
    let width = 0, height = 0, frame = 0, previousTime = 0;
    let targetX = 0, targetY = 0, x = 0, y = 0, strength = 0, targetStrength = 0;
    let points: { x: number; y: number; symbol: string; opacity: number }[] = [];

    function draw() {
      if (!canvas || !context) return;
      context.clearRect(0, 0, width, height);
      context.font = "11px monospace";
      context.textAlign = "center";
      const bounds = canvas.getBoundingClientRect();
      const protectedAreas = [
        ...textRanges.flatMap(range => Array.from(range.getClientRects())),
        ...controls.map(control => control.getBoundingClientRect()),
      ].map(rect => ({
        left: rect.left - bounds.left, right: rect.right - bounds.left,
        top: rect.top - bounds.top, bottom: rect.bottom - bounds.top,
      }));
      for (const point of points) {
        const dx = point.x - x, dy = point.y - y;
        const distance = Math.hypot(dx, dy);
        const influence = Math.exp(-Math.pow(distance / SETTINGS.radius, 2) * 2) * strength;
        const shift = influence * SETTINGS.displacement;
        const drawX = point.x + Math.sin(dy / 65) * shift;
        const drawY = point.y + Math.cos(dx / 70) * shift;
        let quiet = 1;
        for (const area of protectedAreas) {
          const outsideX = Math.max(area.left - drawX, drawX - area.right, 0);
          const outsideY = Math.max(area.top - drawY, drawY - area.bottom, 0);
          quiet = Math.min(quiet, Math.max(0,
            (Math.hypot(outsideX, outsideY) - SETTINGS.textClearance) / SETTINGS.textFade));
          if (quiet === 0) break;
        }
        // Apply the exclusion after displacement so hover cannot move marks onto copy.
        if (quiet === 0) continue;
        context.fillStyle = `rgba(111, 95, 181, ${(point.opacity + influence * SETTINGS.hoverOpacity) * quiet})`;
        context.fillText(point.symbol, drawX, drawY);
      }
    }

    function tick(time: number) {
      frame = 0;
      if (document.hidden) return;
      const ease = 1 - Math.exp(-Math.min(time - (previousTime || time - 16), 50) / 95);
      previousTime = time;
      x += (targetX - x) * ease;
      y += (targetY - y) * ease;
      strength += (targetStrength - strength) * ease;
      draw();
      const revealing = reading?.getAnimations().some(animation => animation.playState === "running");
      if (revealing || (motion.matches && (Math.abs(targetStrength - strength) > .001 || Math.hypot(targetX - x, targetY - y) > .1))) schedule();
    }
    function schedule() {
      if (!frame && !document.hidden) frame = requestAnimationFrame(tick);
    }
    function resize() {
      if (!canvas || !context) return;
      const box = canvas.getBoundingClientRect();
      width = box.width; height = box.height;
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * ratio); canvas.height = Math.round(height * ratio);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      const spacing = width < 768 ? SETTINGS.mobileSpacing : SETTINGS.desktopSpacing;
      points = [];
      for (let row = 0; row * spacing < height + spacing; row++) {
        for (let column = 0; column * spacing < width + spacing; column++) {
          const index = row * 17 + column * 13;
          points.push({ x: column * spacing + 5, y: row * spacing + Math.sin(column / 8) * 12,
            symbol: index % 31 === 0 ? "*" : index % 9 === 0 ? "+" : index % 7 === 0 ? "−" : "·",
            opacity: SETTINGS.restingOpacity * (.35 + .65 * Math.pow(Math.sin(column / 12 + row / 5), 2)) });
        }
      }
      schedule();
    }
    function move(event: PointerEvent) {
      if (!canvas || !motion.matches || event.pointerType === "touch") return;
      const box = canvas.getBoundingClientRect();
      targetX = event.clientX - box.left; targetY = event.clientY - box.top;
      targetStrength = 1; schedule();
    }
    function leave() { targetStrength = 0; schedule(); }
    function changePreference() {
      strength = 0; targetStrength = 0; x = targetX; y = targetY;
      schedule();
    }
    function visibility() {
      cancelAnimationFrame(frame); frame = 0; previousTime = 0;
      targetStrength = 0;
      if (!document.hidden) schedule();
    }
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    if (reading) observer.observe(reading);
    // Start tracking the existing entrance animation only while the hero enters view.
    const intersection = new IntersectionObserver(schedule);
    if (reading) intersection.observe(reading);
    resize();
    window.addEventListener("pointermove", move, { passive: true });
    document.documentElement.addEventListener("pointerleave", leave);
    window.addEventListener("blur", leave);
    window.addEventListener("resize", resize);
    window.addEventListener("scroll", schedule, { passive: true });
    document.addEventListener("visibilitychange", visibility);
    motion.addEventListener("change", changePreference);
    return () => {
      cancelAnimationFrame(frame); observer.disconnect(); intersection.disconnect();
      window.removeEventListener("pointermove", move);
      document.documentElement.removeEventListener("pointerleave", leave);
      window.removeEventListener("blur", leave);
      window.removeEventListener("resize", resize);
      window.removeEventListener("scroll", schedule);
      document.removeEventListener("visibilitychange", visibility);
      motion.removeEventListener("change", changePreference);
    };
  }, []);
  return <canvas ref={canvasRef} className="landing-canvas" aria-hidden="true" />;
}
