export type TranscriptSegment = { start: number; end: number; text: string; speaker: number | null; confidence: number | null };
export type Transcript = {
  status: 'NOT_STARTED' | 'QUEUED' | 'PROCESSING' | 'READY' | 'NO_SPEECH' | 'FAILED';
  language: string; provider: string; model: string; configured: boolean; canGenerate: boolean; canDownload: boolean;
  attempts: number; retryAt: string | null; completedAt: string | null; error: string | null; text: string | null; segments: TranscriptSegment[];
  speakerNames?: Record<string, string>;
  speakerRoles?: Record<string, 'Host' | 'Participant' | 'Guest'>;
  speakerAssignments?: Record<string, string | null>;
  participants?: { id: string; name: string; guest: boolean }[];
  canEditSpeakers?: boolean;
};
export const speakerLabel = (speaker: number | null, names?: Record<string, string>) => names?.[String(speaker)]?.trim() || (speaker === null ? 'Unassigned speaker' : `Speaker ${speaker + 1}`);
export function transcriptTime(seconds: number, subtitles = false) {
  const ms = Math.max(0, Math.round(seconds * 1000));
  const hours = Math.floor(ms / 3600000), minutes = Math.floor(ms / 60000) % 60, secs = Math.floor(ms / 1000) % 60;
  const pad = (value: number) => String(value).padStart(2, '0');
  return subtitles ? `${pad(hours)}:${pad(minutes)}:${pad(secs)},${String(ms % 1000).padStart(3, '0')}` : `${hours ? pad(hours) + ':' : ''}${pad(minutes)}:${pad(secs)}`;
}
export function transcriptExport(transcript: Transcript, title: string, format: 'txt' | 'srt') {
  if (transcript.status !== 'READY' || !transcript.canDownload) throw new Error('Transcript export is not available.');
  // Subtitle players interpret markup; export speech as plain text.
  const plain = (text: string) => text.replace(/<[^>]*>/g, '').replace(/\r?\n/g, ' ').replace(/-->/g, '→');
  if (format === 'srt') return transcript.segments.map((segment, index) => `${index + 1}\n${transcriptTime(segment.start, true)} --> ${transcriptTime(segment.end, true)}\n${plain(speakerLabel(segment.speaker, transcript.speakerNames))}: ${plain(segment.text)}\n`).join('\n');
  return `${title}\nAI-generated transcript — review against the recording. Unassigned voices use numbered labels.\n\n` + transcript.segments.map(segment => `[${transcriptTime(segment.start)}] ${speakerLabel(segment.speaker, transcript.speakerNames)}\n${segment.text}`).join('\n\n');
}
