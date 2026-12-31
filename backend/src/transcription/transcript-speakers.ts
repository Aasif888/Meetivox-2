import type { TranscriptSegment } from './transcription-provider';

export type TranscriptParticipant = { userId: string; displayName: string | null };
export type SpeakerAssignments = Record<string, { participantId: string; name: string } | null>;

// Voice numbers identify clusters, not participant join order. Never zip the
// roster with those numbers. Mixed/group recordings need an explicit host match.
export function transcriptSpeakers(segments: TranscriptSegment[], participants: TranscriptParticipant[], saved: SpeakerAssignments, meetingEnded: boolean, hostId?: string) {
  const keys = [...new Set(segments.map(segment => String(segment.speaker)))];
  const names: Record<string, string> = {};
  const assignments: Record<string, string | null> = {};
  const roles: Record<string, 'Host' | 'Participant' | 'Guest'> = {};
  const single = meetingEnded && participants.length === 1 && keys.length === 1 ? participants[0] : null;
  for (const key of keys) {
    const hasSaved = Object.prototype.hasOwnProperty.call(saved, key);
    const match = saved[key];
    if (hasSaved) {
      // Explicitly clearing a name must also override the single-person fallback.
      assignments[key] = match?.participantId ?? null;
      if (match?.name) names[key] = match.name;
    } else if (single?.displayName?.trim()) {
      names[key] = single.displayName.trim();
      assignments[key] = single.userId;
    }
    const participantId = assignments[key];
    if (names[key] && participantId) {
      roles[key] = participantId === hostId ? 'Host' : participantId.startsWith('guest:') ? 'Guest' : 'Participant';
    }
  }
  return { names, assignments, roles };
}
