import { Injectable } from '@nestjs/common';

export const transcriptLanguages = ['multi', 'en', 'hi'] as const;
export type TranscriptSegment = { start: number; end: number; text: string; speaker: number | null; confidence: number | null };
export type TranscriptResult = { text: string; segments: TranscriptSegment[] };
export class TranscriptionFailure extends Error {
  constructor(public readonly code: string) { super(code); }
}
export function transcriptionMessage(code: string | null) {
  const messages: Record<string, string> = {
    VAD_UNAVAILABLE: 'The local audio check could not run. The workspace owner needs to check the speech detector and FFmpeg installation.',
    INCOMPLETE_CAPTURE: 'Some audio is missing. We could not reliably prepare a recap for this meeting.',
    PROVIDER_AUTH: 'The transcription provider rejected its credentials. The workspace owner needs to check the Deepgram key and permissions.',
    PROVIDER_LIMIT: 'The transcription provider is rate-limited or has insufficient quota. Check the provider account before retrying.',
    PROVIDER_RATE_LIMIT: 'Deepgram is rate-limited. Temporary failures retry automatically, up to three attempts.',
    PROVIDER_TIMEOUT: 'Transcription timed out. The provider may have processed the audio; retrying can incur another charge.',
    PROVIDER_UNAVAILABLE: 'The transcription provider could not complete the request. Please retry later.',
    INVALID_AUDIO: 'The provider could not read the recording audio. Check that the recording plays and contains speech.',
    INVALID_RESPONSE: 'The transcription provider returned incomplete or invalid transcript data. No transcript was saved.',
    STORAGE_UNAVAILABLE: 'The recording could not be accessed. Resolve the recording storage issue before retrying transcription.',
    INTERRUPTED: 'Processing was interrupted and its outcome is uncertain. No automatic resubmission was made; retrying can incur another charge.',
    NOT_CONFIGURED: 'Transcription is not configured. The workspace owner needs to configure Deepgram.',
  };
  return code ? messages[code] || 'Transcription could not be completed. Please retry later.' : null;
}

function object(value: unknown): Record<string, any> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TranscriptionFailure('INVALID_RESPONSE');
  return value as Record<string, any>;
}
// Retain only useful transcript fields, never provider tokens, URLs or raw payloads.
export function parseTranscript(payload: unknown): TranscriptResult {
  const result = object(object(payload).results);
  const alternative = result.channels?.[0]?.alternatives?.[0];
  if (!alternative || typeof alternative.transcript !== 'string' || alternative.transcript.length > 2_000_000) throw new TranscriptionFailure('INVALID_RESPONSE');
  const text = alternative.transcript.trim();
  const utterances = result.utterances ?? (text ? null : []);
  if (!Array.isArray(utterances) || utterances.length > 20000 || (text && !utterances.length)) throw new TranscriptionFailure('INVALID_RESPONSE');
  let previous = -1;
  const segments = utterances.map((value: unknown): TranscriptSegment => {
    const item = object(value);
    if (typeof item.start !== 'number' || typeof item.end !== 'number' || !Number.isFinite(item.start) || !Number.isFinite(item.end) || item.start < 0 || item.start < previous || item.end <= item.start || item.end > 14401 || typeof item.transcript !== 'string' || !item.transcript.trim() || item.transcript.length > 20000) throw new TranscriptionFailure('INVALID_RESPONSE');
    previous = item.start;
    if (item.speaker != null && (!Number.isInteger(item.speaker) || item.speaker < 0 || item.speaker > 1000)) throw new TranscriptionFailure('INVALID_RESPONSE');
    if (item.confidence != null && (typeof item.confidence !== 'number' || !Number.isFinite(item.confidence) || item.confidence < 0 || item.confidence > 1)) throw new TranscriptionFailure('INVALID_RESPONSE');
    return { start: item.start, end: item.end, text: item.transcript.trim(), speaker: item.speaker ?? null, confidence: item.confidence ?? null };
  });
  if (!text && segments.length) throw new TranscriptionFailure('INVALID_RESPONSE');
  return { text, segments };
}

@Injectable()
export class TranscriptionProvider {
  get configured() { return process.env.TRANSCRIPTION_ENABLED !== 'false' && Boolean(process.env.DEEPGRAM_API_KEY?.trim()); }
  async transcribe(url: string, language: string, signal?: AbortSignal): Promise<TranscriptResult> {
    if (!this.configured) throw new TranscriptionFailure('NOT_CONFIGURED');
    if (!(transcriptLanguages as readonly string[]).includes(language)) throw new TranscriptionFailure('INVALID_RESPONSE');
    const query = new URLSearchParams({ model: 'nova-3', language, smart_format: 'true', utterances: 'true', diarize_model: 'v2', mip_opt_out: 'true' });
    const timeout = AbortSignal.timeout(600000);
    try {
      const response = await fetch(`https://api.deepgram.com/v1/listen?${query}`, {
        method: 'POST', headers: { Authorization: `Token ${process.env.DEEPGRAM_API_KEY!.trim()}`, 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ url }), redirect: 'error', signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      });
      if (!response.ok) {
        await response.body?.cancel();
        throw new TranscriptionFailure([401, 403].includes(response.status) ? 'PROVIDER_AUTH' : response.status === 429 ? 'PROVIDER_RATE_LIMIT' : response.status === 402 ? 'PROVIDER_LIMIT' : response.status === 504 ? 'PROVIDER_TIMEOUT' : [400, 422].includes(response.status) ? 'INVALID_AUDIO' : 'PROVIDER_UNAVAILABLE');
      }
      if (!response.headers.get('content-type')?.includes('application/json') || !response.body) {
        await response.body?.cancel(); throw new TranscriptionFailure('INVALID_RESPONSE');
      }
      const reader = response.body.getReader(); const chunks: Uint8Array[] = []; let size = 0;
      try {
        while (true) {
          const chunk = await reader.read(); if (chunk.done) break;
          size += chunk.value.length;
          if (size > 20_000_000) throw new TranscriptionFailure('INVALID_RESPONSE');
          chunks.push(chunk.value);
        }
      } finally { await reader.cancel().catch(() => {}); }
      let data: unknown;
      try { data = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw new TranscriptionFailure('INVALID_RESPONSE'); }
      return parseTranscript(data);
    } catch (error) {
      if (error instanceof TranscriptionFailure) throw error;
      // A lost connection does not prove the provider rejected the audio.
      throw new TranscriptionFailure(timeout.aborted && !signal?.aborted ? 'PROVIDER_TIMEOUT' : 'INTERRUPTED');
    }
  }
}
