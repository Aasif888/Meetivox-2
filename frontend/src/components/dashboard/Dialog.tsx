'use client';
import { useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';

// Native modal dialogs provide focus trapping, Escape, and an inert backdrop.
export function Dialog({ title, children, onClose, drawer = false, className = '' }: {
  title: string; children: React.ReactNode; onClose: () => void; drawer?: boolean; className?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const restoreFocus = useRef<HTMLElement | null>(typeof document === 'undefined' ? null : document.activeElement as HTMLElement);
  const titleId = useId();
  useEffect(() => {
    const previousFocus = restoreFocus.current;
    const previousOverflow = document.body.style.overflow;
    const dialog = ref.current;
    dialog?.showModal();
    document.body.style.overflow = 'hidden';
    return () => {
      dialog?.close();
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus();
    };
  }, []);
  return <dialog ref={ref} className={`workspace-dialog ${drawer ? 'workspace-drawer' : ''} ${className}`} aria-labelledby={titleId}
    onCancel={event => { event.preventDefault(); onClose(); }}
    onClick={event => { if (event.target === event.currentTarget) {
      const bounds = event.currentTarget.getBoundingClientRect();
      if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) onClose();
    } }}>
    <div className="dialog-heading"><h2 id={titleId}>{title}</h2><button autoFocus type="button" className="ws-icon-button" aria-label="Close dialog" onClick={onClose}><X /></button></div>
    {children}
  </dialog>;
}
