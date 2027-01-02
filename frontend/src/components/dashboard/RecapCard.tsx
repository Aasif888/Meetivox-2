'use client';
import Link from 'next/link';
import { useEffect, useId, useRef, useState } from 'react';
import { ChevronDown, FileText, MoreVertical, Presentation, Share2, Trash2 } from 'lucide-react';
import type { Recording } from '@/lib/recordings-api';
import { AiRecapView, RecapStatus, recapPresentation, useAiRecap } from './AiRecapPanel';

function meetingDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Date unavailable';
  return `${date.toLocaleDateString('en-GB', {day:'numeric', month:'short', year:'numeric'})} · ${date.toLocaleTimeString('en-US', {hour:'numeric', minute:'2-digit'})}`;
}

export function RecapCard({ item, busy, canDelete, onTranscript, onDelete, onShare }: {
  item: Recording; busy: boolean; canDelete: boolean; onTranscript: () => void; onDelete: () => void; onShare: () => void;
}) {
  const recap = useAiRecap({meetingId:item.meetingId});
  const status = recapPresentation(recap.data, recap.error, item.status);
  const [open, setOpen] = useState(false), [menu, setMenu] = useState(false);
  const contentId = useId(), titleId = useId();
  const menuRef = useRef<HTMLDivElement>(null), menuButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!menu) return;
    menuRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus();
    const outside = (event: PointerEvent) => { if (!menuRef.current?.contains(event.target as Node)) setMenu(false); };
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); setMenu(false); menuButton.current?.focus(); }
      if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
        event.preventDefault();
        const buttons = Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? []);
        const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length;
        buttons[next]?.focus();
      }
    };
    document.addEventListener('pointerdown', outside); menuRef.current?.addEventListener('keydown', key);
    const element = menuRef.current;
    return () => { document.removeEventListener('pointerdown', outside); element?.removeEventListener('keydown', key); };
  }, [menu]);
  const content = recap.data?.content;
  // Older recaps have no headline. Prefer an existing substantive point to a self-introduction.
  const introduction = /\bintroduced (?:himself|herself|themselves)\b|(?:अपना|खुद का|स्वयं का) परिचय/i;
  const preview = status.kind === 'ready'
    ? content?.headline || content?.overview.find(point => !introduction.test(point.text))?.text || content?.actions[0]?.text || content?.overview[0]?.text || 'Open the recap to review your meeting notes.'
    : status.description;
  const transcriptReady = recap.data?.transcriptStatus === 'READY';

  return <article className={`recap-card ${open ? 'is-expanded' : ''}`} aria-labelledby={titleId}>
    <header className="recap-card-heading">
      <span className="recap-card-icon" aria-hidden="true"><FileText size={20} /></span>
      <div className="recap-card-identity"><h3 id={titleId}>{item.title}</h3><p><time dateTime={item.createdAt}>{meetingDate(item.createdAt)}</time><span aria-hidden="true"> · </span>{item.owner ? `Hosted by you · ${item.recapAudience === 'JOINED' ? 'Shared with participants' : 'Only you'}` : 'Shared by the host'}</p></div>
      <div className="recap-card-state"><RecapStatus status={status} />{item.owner && <div className="recap-more" ref={menuRef} onBlur={event => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget as Node)) setMenu(false); }}>
        <button type="button" className="recap-more-button" ref={menuButton} aria-label={`More options for ${item.title}`} aria-haspopup="menu" aria-expanded={menu} disabled={busy} onClick={() => setMenu(value => !value)}><MoreVertical size={18} /></button>
        {menu && <div className="recap-more-menu" role="menu" aria-label="Recap options"><button type="button" role="menuitem" onClick={() => { menuButton.current?.focus(); setMenu(false); onShare(); }}><Share2 size={16} />Sharing</button>{canDelete && <button type="button" className="is-danger" role="menuitem" onClick={() => { menuButton.current?.focus(); setMenu(false); onDelete(); }}><Trash2 size={16} />{item.status === 'DELETING' ? 'Retry deletion' : 'Delete meeting notes'}</button>}</div>}
      </div>}</div>
    </header>
    <p className="recap-card-preview">{preview}</p>
    <div className="recap-card-actions">
      {status.kind === 'ready' && <button type="button" className="recap-open-button" aria-expanded={open} aria-controls={contentId} onClick={() => setOpen(value => !value)}><FileText size={16} />{open ? 'Hide AI recap' : 'See AI recap'}<ChevronDown size={16} aria-hidden="true" /></button>}
      {transcriptReady && <button type="button" className="recap-secondary-button" disabled={busy} onClick={onTranscript}><FileText size={16} />Transcript</button>}
      <Link className="recap-secondary-button" href={`/meeting/${encodeURIComponent(item.meetingId)}/notes`}><Presentation size={16} />Whiteboard Notes</Link>
      {!open && status.kind === 'failed' && recap.data?.automatic && recap.data.owner && recap.data.canRetry && <button type="button" className="recap-retry-button" disabled={recap.busy} onClick={() => void recap.update({enabled:true,consent:true,language:recap.data!.language,retry:true})}>{recap.busy ? 'Retrying…' : 'Retry recap'}</button>}
      {!open && recap.error && <button type="button" className="recap-retry-button" onClick={recap.refresh}>Try again</button>}
    </div>
    {open && status.kind === 'ready' && <div className="recap-expanded" id={contentId}><AiRecapView recap={recap} recordingStatus={item.status} /></div>}
    {item.expiresAt && <p className="recap-availability">{item.status === 'EXPIRED' ? 'Notes expired on' : 'Notes available until'} {new Date(item.expiresAt).toLocaleDateString('en-GB', {day:'numeric',month:'short',year:'numeric'})}</p>}
  </article>;
}
