'use client';
import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

// Portal menus escape canvas clipping, including when the room is fullscreen.
export function MeetingPopover({ anchor, title, children, onClose, className = '', compact = false, align = 'end' }: {
  anchor: HTMLElement; title: string; children: React.ReactNode; onClose: () => void; className?: string; compact?: boolean; align?: 'start' | 'end';
}) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose); close.current = onClose;
  const [position, setPosition] = useState({ left: 8, top: 8, ready: false });
  useLayoutEffect(() => {
    const menu = ref.current!;
    // This portal may sit outside the route-scoped Next font variable.
    menu.style.fontFamily = getComputedStyle(anchor).fontFamily;
    const place = () => {
      const viewport = window.visualViewport;
      const width = viewport?.width || innerWidth, height = viewport?.height || innerHeight;
      const leftEdge = viewport?.offsetLeft || 0, topEdge = viewport?.offsetTop || 0;
      menu.style.maxWidth = `${Math.max(100, width - 16)}px`;
      const a = anchor.getBoundingClientRect();
      const aboveSpace = Math.max(0, a.top - topEdge - 16), belowSpace = Math.max(0, topEdge + height - a.bottom - 16);
      const upwards = aboveSpace >= 120 || aboveSpace >= belowSpace;
      menu.style.maxHeight = `${upwards ? aboveSpace : belowSpace}px`;
      // Entrance transforms must not feed back into placement measurements.
      const box = { width: menu.offsetWidth, height: menu.offsetHeight };
      const next = { left: Math.max(leftEdge + 8, Math.min(align === 'start' ? a.left : a.right - box.width, leftEdge + width - box.width - 8)), top: Math.max(topEdge + 8, upwards ? a.top - box.height - 8 : a.bottom + 8), ready: true };
      setPosition(current => current.ready && current.left === next.left && current.top === next.top ? current : next);
    };
    place(); const observer = new ResizeObserver(place); observer.observe(menu); observer.observe(anchor);
    window.addEventListener('resize', place); window.visualViewport?.addEventListener('resize', place);
    const outside = (event: PointerEvent) => { if (!menu.contains(event.target as Node) && !anchor.contains(event.target as Node)) close.current(); };
    // The canvas can retain keyboard focus after a toolbar click. Escape must
    // still close the topmost popover before the editor handles that key.
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); close.current(); } };
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close.current(); }
      if (!['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key) || /INPUT|TEXTAREA|SELECT/.test((event.target as HTMLElement).tagName)) return;
      const items = [...menu.querySelectorAll<HTMLElement>('button:not(:disabled),a[href],summary')].filter(item => item.getClientRects().length);
      const index = items.indexOf(document.activeElement as HTMLElement);
      event.preventDefault(); items[event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : (index + (['ArrowUp', 'ArrowLeft'].includes(event.key) ? -1 : 1) + items.length) % items.length]?.focus();
    };
    document.addEventListener('pointerdown', outside); document.addEventListener('keydown', escape, true); menu.addEventListener('keydown', key);
    return () => { observer.disconnect(); window.removeEventListener('resize', place); window.visualViewport?.removeEventListener('resize', place); document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape, true); menu.removeEventListener('keydown', key); if (menu.contains(document.activeElement) || document.activeElement === document.body) anchor.focus(); };
  }, [anchor, align]);
  useLayoutEffect(() => {
    // Focus only once the positioned portal is visible to the browser.
    if (position.ready) ref.current?.querySelector<HTMLElement>('button:not(:disabled),input,select')?.focus();
  }, [anchor, position.ready]);
  return createPortal(<div ref={ref} className={`meeting-popover ${className}`} role="dialog" aria-label={title} style={{ left: position.left, top: position.top, visibility: position.ready ? 'visible' : 'hidden' }} onBlur={event => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget as Node) && event.relatedTarget !== anchor) close.current(); }}>
    {!compact && <header><span>{title}</span><button aria-label={`Close ${title}`} title={`Close ${title}`} onClick={onClose}><X size={16} /></button></header>}{children}
  </div>, document.fullscreenElement || document.body);
}
