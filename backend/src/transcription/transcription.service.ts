import { BadRequestException, ConflictException, ForbiddenException, Injectable, OnModuleDestroy, OnModuleInit, ServiceUnavailableException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { backgroundTimer } from '../common/background-timer';
import { RecordingDatabase } from '../recordings/recording-database.service';
import { RecordingsService } from '../recordings/recordings.service';
import { RecordingRow } from '../recordings/recording-types';
import { B2StorageService } from '../recordings/b2-storage.service';
import { TranscriptionFailure, TranscriptionProvider, TranscriptSegment, transcriptLanguages, transcriptionMessage } from './transcription-provider';

type Job = { recordingId: string; status: string; language: string; model: string; requestedBy: string; attempts: number; runId: string | null; text: string | null; segments: TranscriptSegment[] | null; errorCode: string | null; updatedAt: Date; completedAt: Date | null };
const usable = (row: RecordingRow) => row.status === 'READY' && !(row.expiresAt && row.expiresAt.getTime() <= Date.now());
const retryableErrors = ['PROVIDER_RATE_LIMIT', 'PROVIDER_UNAVAILABLE', 'STORAGE_UNAVAILABLE'];

@Injectable()
export class TranscriptionService implements OnModuleInit, OnModuleDestroy {
  private timer?: ReturnType<typeof setInterval>;
  private running = false;
  private stopped = false;
  private abort = new AbortController();
  constructor(private readonly db: RecordingDatabase, private readonly recordings: RecordingsService, private readonly storage: B2StorageService, private readonly provider: TranscriptionProvider) {}
  private async requireSchema() {
    const [row] = await this.db.query<{ present: boolean }>(`SELECT to_regclass('public."RecordingTranscript"') IS NOT NULL AS present`);
    if (!row?.present) throw new ServiceUnavailableException('Transcription storage is not set up. Apply the recording transcription migration.');
  }
  private dto(job: Job | undefined, row: RecordingRow, userId: string) {
    const owner = row.ownerId === userId;
    const retrying = job?.status === 'QUEUED' && retryableErrors.includes(job.errorCode || '');
    const retryAt = job && (job.status === 'FAILED' || retrying) ? new Date(job.updatedAt.getTime() + (retrying && job.attempts > 1 ? 300000 : 60000)) : null;
    return {
      status: job?.status || 'NOT_STARTED', language: job?.language || 'multi', model: job?.model || 'nova-3', provider: 'Deepgram',
      configured: this.provider.configured, canGenerate: owner && this.provider.configured && (!job || job.status === 'FAILED' && job.attempts < 5 && (!retryAt || retryAt.getTime() <= Date.now())),
      canDownload: owner || row.allowDownloads, attempts: job?.attempts || 0, retryAt, completedAt: job?.completedAt || null,
      error: transcriptionMessage(job?.errorCode || null), text: job?.status === 'READY' ? job.text : null,
      segments: job?.status === 'READY' ? job.segments || [] : [],
    };
  }
  async get(id: string, userId: string, type: 'MEETING' | 'WEBINAR' = 'MEETING') {
    const recording = await this.recordings.accessible(id, userId, type);
    if (!usable(recording)) throw new ConflictException('Transcripts are available only for ready, unexpired recordings.');
    await this.requireSchema();
    const [job] = await this.db.query<Job>(`SELECT * FROM "RecordingTranscript" WHERE "recordingId"=$1`, [id]);
    return this.dto(job, recording, userId);
  }
  async request(id: string, userId: string, body: unknown, type: 'MEETING' | 'WEBINAR' = 'MEETING') {
    const recording = await this.recordings.accessible(id, userId, type);
    if (recording.ownerId !== userId) throw new ForbiddenException('Only the recording host can request transcription.');
    if (!usable(recording)) throw new ConflictException('Wait for a ready, unexpired recording before requesting transcription.');
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new BadRequestException('Choose a transcript language and confirm audio processing.');
    const input = body as Record<string, unknown>;
    if (input.consent !== true || typeof input.language !== 'string' || !(transcriptLanguages as readonly string[]).includes(input.language) || Object.keys(input).some(key => !['consent', 'language'].includes(key))) throw new BadRequestException('Choose a supported language and confirm audio processing.');
    await this.requireSchema();
    if (!this.provider.configured) throw new ServiceUnavailableException(transcriptionMessage('NOT_CONFIGURED')!);
    if (!recording.durationSeconds || recording.durationSeconds > 14400 || Number(recording.sizeBytes) > 1_000_000_000) throw new BadRequestException('Transcription currently supports recordings up to 4 hours and 1 GB with a verified duration.');
    await this.db.transaction(async client => {
      // Serialize requests/retries with parent deletion; no provider call inside a transaction.
      const { rows: parents } = await client.query<{ status: string; expiresAt: Date | null }>(`SELECT status,"expiresAt" FROM "Recording" WHERE id=$1 FOR UPDATE`, [id]);
      if (!parents[0] || parents[0].status !== 'READY' || parents[0].expiresAt && parents[0].expiresAt.getTime() <= Date.now()) throw new ConflictException('This recording is no longer available.');
      const { rows } = await client.query<Job>(`SELECT * FROM "RecordingTranscript" WHERE "recordingId"=$1`, [id]);
      const existing = rows[0];
      if (existing && existing.status !== 'FAILED') return;
      if (existing && (existing.attempts >= 5 || existing.updatedAt.getTime() + 60000 > Date.now())) throw new ConflictException(existing.attempts >= 5 ? 'Transcription retry limit reached. Ask the workspace owner to investigate.' : 'Wait one minute before retrying transcription.');
      await client.query(`INSERT INTO "RecordingTranscript" ("recordingId","requestedBy",language) VALUES ($1,$2,$3)
        ON CONFLICT ("recordingId") DO UPDATE SET status='QUEUED',language=$3,"errorCode"=NULL,"runId"=NULL,"startedAt"=NULL,"completedAt"=NULL,"updatedAt"=now()`, [id, userId, input.language]);
    });
    return this.get(id, userId, type);
  }
  async tick() {
    if (this.running || this.stopped || !this.db.configured) return;
    this.running = true;
    try {
      await this.requireSchema();
      await this.db.query(`DELETE FROM "RecordingTranscript" t USING "Recording" r WHERE r.id=t."recordingId" AND (r.status IN ('DELETING','DELETED') OR r."expiresAt"<=now())`);
      // An uncertain provider request is never automatically resubmitted after a crash.
      await this.db.query(`UPDATE "RecordingTranscript" SET status='FAILED',"errorCode"='INTERRUPTED',"runId"=NULL,"updatedAt"=now() WHERE status='PROCESSING' AND "startedAt"<now()-interval '15 minutes'`);
      if (!this.provider.configured) return;
      const runId = randomUUID();
      const [job] = await this.db.query<Job>(`UPDATE "RecordingTranscript" SET status='PROCESSING',"runId"=$1,"startedAt"=now(),"updatedAt"=now(),attempts=attempts+1
        WHERE "recordingId"=(SELECT t."recordingId" FROM "RecordingTranscript" t JOIN "Recording" r ON r.id=t."recordingId"
          WHERE t.status='QUEUED' AND t.attempts<5 AND (t."errorCode" IS NULL OR t."updatedAt"<=now()-(CASE WHEN t.attempts=1 THEN 60 ELSE 300 END * interval '1 second'))
          AND r.status='READY' AND (r."expiresAt" IS NULL OR r."expiresAt">now()) ORDER BY t."createdAt" LIMIT 1 FOR UPDATE OF t SKIP LOCKED) RETURNING *`, [runId]);
      if (!job) return;
      try {
        // Job scope comes from the stored parent, never a client-supplied type.
        const [parent] = await this.db.query<{ meetingType: 'MEETING' | 'WEBINAR' }>(`SELECT m."meetingType" FROM "Recording" r JOIN "Meeting" m ON m.id=r."meetingId" WHERE r.id=$1`, [job.recordingId]);
        if (!parent || !['MEETING', 'WEBINAR'].includes(parent.meetingType)) throw new TranscriptionFailure('STORAGE_UNAVAILABLE');
        const recording = await this.recordings.accessible(job.recordingId, job.requestedBy, parent.meetingType);
        if (!usable(recording)) throw new TranscriptionFailure('STORAGE_UNAVAILABLE');
        let url: string;
        try { url = (await this.storage.transcriptionUrl(recording.objectKey, recording.versionId)).url; }
        catch { throw new TranscriptionFailure('STORAGE_UNAVAILABLE'); }
        const result = await this.provider.transcribe(url, job.language, this.abort.signal);
        // Late results cannot resurrect deleted data or overwrite a newer attempt.
        await this.db.query(`UPDATE "RecordingTranscript" t SET status='READY',text=$3,segments=$4::jsonb,"errorCode"=NULL,"completedAt"=now(),"updatedAt"=now(),"runId"=NULL
          FROM "Recording" r WHERE t."recordingId"=$1 AND t."runId"=$2 AND t.status='PROCESSING' AND r.id=t."recordingId" AND r.status='READY' AND (r."expiresAt" IS NULL OR r."expiresAt">now())`, [job.recordingId, runId, result.text, JSON.stringify(result.segments)]);
      } catch (error) {
        const code = error instanceof TranscriptionFailure ? error.code : 'INTERRUPTED';
        const retry = retryableErrors.includes(code) && job.attempts < 3;
        await this.db.query(`UPDATE "RecordingTranscript" SET status=$4,"errorCode"=$3,"runId"=NULL,"updatedAt"=now() WHERE "recordingId"=$1 AND "runId"=$2 AND status='PROCESSING'`, [job.recordingId, runId, code, retry ? 'QUEUED' : 'FAILED']);
      }
    } catch { /* Persisted jobs survive database outages. Never log transcript data. */ }
    finally { this.running = false; }
  }
  onModuleInit() { this.timer = backgroundTimer(() => this.tick(), 5000); }
  onModuleDestroy() { this.stopped = true; clearInterval(this.timer); this.abort.abort(); }
}
