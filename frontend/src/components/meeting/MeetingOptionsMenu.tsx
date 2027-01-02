'use client';

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/** An overlay anchored to its toolbar button; never participates in room layout. */
export function MeetingOptionsMenu({ anchor, open, onClose, children, id = 'meeting-options-menu', label = 'Meeting options' }: {
  anchor: HTMLElement | null; open: boolean; onClose: () => void; children: ReactNode; id?: string; label?: string;
}) {
  const menuRef = useRef<HTMLDivElement>(null);
  const close = useRef(onClose); close.current = onClose;
  const [present, setPresent] = useState(open);

  useLayoutEffect(() => { if (open) setPresent(true); }, [open]);
  useEffect(() => {
    if (open || !present) return;
    const timer = setTimeout(() => setPresent(false), 150);
    return () => clearTimeout(timer);
  }, [open, present]);

  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (!present || !anchor || !menu) return;
    menu.style.fontFamily = getComputedStyle(anchor).fontFamily;
    const viewport = window.visualViewport;
    const place = () => {
      const edge = 12, gap = 10;
      const x = viewport?.offsetLeft || 0, y = viewport?.offsetTop || 0;
      const width = viewport?.width || innerWidth, height = viewport?.height || innerHeight;
      const button = anchor.getBoundingClientRect();
      const above = Math.max(0, button.top - y - edge - gap);
      const below = Math.max(0, y + height - edge - button.bottom - gap);
      // The call toolbar is at the bottom. Only flip for an unusually short
      // viewport where the button has moved up and there is more room below.
      const upwards = above >= 120 || above >= below;
      menu.style.maxWidth = `${Math.max(0, width - edge * 2)}px`;
      menu.style.maxHeight = `${upwards ? above : below}px`;
      const left = Math.max(x + edge, Math.min(button.left, x + width - edge - menu.offsetWidth));
      const top = upwards ? button.top - gap - menu.offsetHeight : button.bottom + gap;
      menu.style.left = `${left}px`;
      menu.style.top = `${Math.max(y + edge, top)}px`;
      menu.style.transformOrigin = `${Math.max(0, button.left + button.width / 2 - left)}px ${upwards ? 'bottom' : 'top'}`;
      menu.style.visibility = 'visible';
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(menu); observer.observe(anchor);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    viewport?.addEventListener('resize', place);
    viewport?.addEventListener('scroll', place);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
      viewport?.removeEventListener('resize', place);
      viewport?.removeEventListener('scroll', place);
    };
  }, [anchor, present]);

  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (!open || !present || !anchor || !menu) return;
    const items = () => [...menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')].filter(item => item.getClientRects().length);
    items()[0]?.focus({ preventScroll: true });
    const outside = (event: PointerEvent) => {
      if (!menu.contains(event.target as Node) && !anchor.contains(event.target as Node)) close.current();
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault(); event.stopImmediatePropagation(); close.current();
      } else if (event.key === 'Tab') {
        // Return to the trigger before the browser advances to the next control.
        anchor.focus({ preventScroll: true }); close.current();
      } else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
        event.preventDefault(); event.stopImmediatePropagation();
        const buttons = items(), index = buttons.indexOf(document.activeElement as HTMLButtonElement);
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (index + (event.key === 'ArrowUp' ? -1 : 1) + buttons.length) % buttons.length;
        buttons[next]?.focus();
      }
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', key, true);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', key, true);
      if (menu.contains(document.activeElement)) anchor.focus({ preventScroll: true });
    };
  }, [open, present, anchor]);

  if (!present || !anchor) return null;
  return createPortal(<div ref={menuRef} id={id} className="meeting-popover meeting-options-menu" role="menu" aria-label={label} aria-hidden={!open} inert={!open} data-state={open ? 'open' : 'closed'} style={{ visibility: 'hidden' }}
    onClick={event => { if ((event.target as Element).closest('button[role="menuitem"]:not(:disabled)')) close.current(); }}
    onBlur={event => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget as Node) && event.relatedTarget !== anchor) close.current(); }}>
    {children}
  </div>, document.fullscreenElement || document.body);
}
