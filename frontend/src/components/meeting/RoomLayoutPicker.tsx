'use client';
import { Check, LayoutGrid, PanelsTopLeft, PanelRight } from 'lucide-react';
import type { RoomLayout } from '@/lib/room-layout';

const layouts = [
  { value: 'grid', label: 'Grid', icon: LayoutGrid },
  { value: 'speaker', label: 'Speaker', icon: PanelsTopLeft },
  { value: 'sidebar', label: 'Sidebar', icon: PanelRight },
] as const;

/** Participant layout choices live in Adjust layout, never in the board header. */
export function RoomLayoutPicker({ value, onChange }: { value: RoomLayout; onChange: (value: RoomLayout) => void }) {
  return <div className="room-layout-options" role="radiogroup" aria-label="Participant layout" onKeyDown={event => {
    const step = ['ArrowDown','ArrowRight'].includes(event.key) ? 1 : ['ArrowUp','ArrowLeft'].includes(event.key) ? -1 : 0;
    if (!step && event.key !== 'Home' && event.key !== 'End') return;
    event.preventDefault();
    const index = layouts.findIndex(layout => layout.value === value);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? layouts.length - 1 : (index + step + layouts.length) % layouts.length;
    onChange(layouts[next].value);
    event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]')[next]?.focus();
  }}>
    {layouts.map(({ value: choice, label, icon: Icon }) => <button type="button" key={choice} role="radio" aria-checked={choice === value} tabIndex={choice === value ? 0 : -1} onClick={() => onChange(choice)}><Icon size={22} /><span>{label}</span>{choice === value && <Check size={18} />}</button>)}
  </div>;
}
