/** Presentation only: keep the SDK identity and authorization data untouched. */
export function participantDisplay(value?: string | null) {
  const original = value?.trim().replace(/\s+/g, ' ') || 'Participant';
  if (/^\d{2,4}[/-][\p{L}\d]+[/-]\d+$/u.test(original)) return { name: 'Participant', secondary: original, initials: '?' };
  // Recognize a roll-number prefix only when a name follows it.
  const match = original.match(/^(\d{2,4}[/-][\p{L}\d]+[/-]\d+)\s+(.+)$/u);
  const name = match?.[2] || original;
  const words = name.match(/[\p{L}\p{M}]+(?:['’.-][\p{L}\p{M}]+)*/gu) || [];
  const initials = words.length ? [words[0], ...(words.length > 1 ? [words[words.length - 1]] : [])].map(word => Array.from(word || '')[0]).join('').toLocaleUpperCase() : '?';
  return { name, secondary: match?.[1] || null, initials };
}

export function meetingDuration(startedAt: string | null, now: number) {
  const start = startedAt ? Date.parse(startedAt) : NaN;
  if (!Number.isFinite(start) || start > now) return null;
  const seconds = Math.floor((now - start) / 1000);
  const hours = Math.floor(seconds / 3600);
  return `${hours ? hours + ':' : ''}${String(Math.floor(seconds / 60) % 60).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}
