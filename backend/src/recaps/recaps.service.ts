import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, OnModuleDestroy, OnModuleInit, ServiceUnavailableException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { backgroundTimer } from '../common/background-timer';
import { RecordingDatabase } from '../recordings/recording-database.service';
import { RecordingsService, requireUuid } from '../recordings/recordings.service';
import { recordingError } from '../recordings/recording-types';
import { TranscriptionService } from '../transcription/transcription.service';
import { TranscriptionProvider, TranscriptSegment, transcriptionMessage } from '../transcription/transcription-provider';
import { SummaryFailure, SummaryProvider, SummaryResult, summaryMessage } from './summary-provider';
import { meaningfulTranscript } from '../transcription/meaningful-transcript';

type Scope = 'MEETING' | 'WEBINAR';
type Meeting = { id: string; ownerId: string; meetingType: Scope; endedAt: Date | null };
type Preference = { enabled: boolean; automatic: boolean; language: string; requestedBy: string; published: boolean; consentedAt: Date };
type Job = { recordingId: string; status: string; attempts: number; content: SummaryResult | null; errorCode: string | null; nextAttemptAt: Date; completedAt: Date | null; updatedAt: Date };

@Injectable()
export class RecapsService implements OnModuleInit, OnModuleDestroy {
  private timer?: ReturnType<typeof setInterval>;
  private running = false;
  private stopped = false;
  private abort = new AbortController();
  constructor(private readonly db: RecordingDatabase, private readonly recordings: RecordingsService, private readonly transcription: TranscriptionService, private readonly speech: TranscriptionProvider, private readonly summaries: SummaryProvider) {}
  private async schema() {
    const [row] = await this.db.query<{ ready: boolean }>(`SELECT to_regclass('public."RecordingSummary"') IS NOT NULL AND to_regclass('public."MeetingAiRecap"') IS NOT NULL AS ready`);
    if (!row?.ready) throw new ServiceUnavailableException('AI recap storage is not set up. Apply the AI recap migration.');
  }
  private async meeting(id: string, userId: string, type: Scope) {
    requireUuid(id);
    const [meeting] = await this.db.query<Meeting>(`SELECT id,"ownerId","meetingType","endedAt" FROM "Meeting" WHERE id=$1 AND "meetingType"=$2`, [id, type]);
    if (!meeting) throw new NotFoundException('Meeting not found.');
    if (meeting.ownerId !== userId) {
      if (type === 'WEBINAR') throw new NotFoundException('Webinar not found.');
      const [recording] = await this.db.query<{ id: string }>(`SELECT id FROM "Recording" WHERE "meetingId"=$1`, [id]);
      if (!recording) throw new NotFoundException('Recap not found or not shared with you.');
      await this.recordings.accessible(recording.id, userId);
    }
    return meeting;
  }
  async webinarMeeting(id: string, owner: string) {
    requireUuid(id);
    const [row] = await this.db.query<{ meetingId: string }>(`SELECT "meetingId" FROM "Webinar" WHERE id=$1 AND "ownerId"=$2`, [id, owner]);
    if (!row) throw new NotFoundException('Webinar not found.');
    return row.meetingId;
  }
  async get(id: string, userId: string, type: Scope = 'MEETING') {
    const meeting = await this.meeting(id, userId, type); await this.schema();
    const [pref] = await this.db.query<Preference>(`SELECT * FROM "MeetingAiRecap" WHERE "meetingId"=$1`, [id]);
    const [recording] = await this.db.query<{ id: string; status: string; expiresAt: Date | null; partialCapture: boolean; errorCode: string | null }>(`SELECT id,status,"expiresAt","partialCapture","errorCode" FROM "Recording" WHERE "meetingId"=$1 AND "captureKind"=$2 ORDER BY "createdAt" DESC LIMIT 1`, [id,pref?.automatic ? 'AUDIO' : 'VIDEO']);
    const available = recording && !['DELETING','DELETED','FAILED'].includes(recording.status) && !(recording.expiresAt && recording.expiresAt.getTime() <= Date.now());
    const [job] = available ? await this.db.query<Job>(`SELECT * FROM "RecordingSummary" WHERE "recordingId"=$1`, [recording.id]) : [];
    const [transcript] = available ? await this.db.query<{ status: string; errorCode: string | null; attempts: number }>(`SELECT status,"errorCode",attempts FROM "RecordingTranscript" WHERE "recordingId"=$1`, [recording.id]) : [];
    const owner = meeting.ownerId === userId;
    return { owner, enabled: pref?.enabled || false, automatic: pref?.automatic || false, language: pref?.language || 'multi', published: pref?.published || false,
      meetingActive: !meeting.endedAt,
      audioStatus: pref?.automatic ? recording?.status ?? 'NOT_STARTED' : null,
      status: !pref?.enabled ? 'DISABLED' : recording && !available ? 'RECORDING_UNAVAILABLE' : recording?.status === 'NO_AUDIO' ? 'NO_AUDIO' : transcript?.status === 'NO_SPEECH' ? 'NO_SPEECH' : job?.status || 'WAITING_RECORDING',
      transcriptStatus: transcript?.status || 'NOT_STARTED', transcriptError: transcriptionMessage(transcript?.errorCode || null),
      recordingError: recording && ['STARTING','RECORDING','PROCESSING','FAILED'].includes(recording.status) ? recordingError(recording.errorCode) : null,
      error: summaryMessage(job?.errorCode || null), content: pref?.enabled && job?.status === 'READY' ? job.content : null,
      attempts: job?.attempts || 0, retryAt: job?.status === 'RETRY_WAIT' ? job.nextAttemptAt : job?.status === 'FAILED' ? new Date(job.updatedAt.getTime() + 60000) : null,
      canRetry: owner && job?.status === 'FAILED' && job.attempts < 3 && (transcript?.status !== 'FAILED' || transcript.attempts < 5) && job.updatedAt.getTime() + 60000 <= Date.now(),
      completedAt: job?.completedAt || null, partialCapture: recording?.partialCapture || false,
      configured: { transcription: this.speech.configured, summary: this.summaries.configured },
    };
  }
  async configure(id: string, userId: string, body: unknown, type: Scope = 'MEETING') {
    const meeting = await this.meeting(id, userId, type);
    if (meeting.ownerId !== userId) throw new ForbiddenException('Only the host can change AI recap processing.');
    await this.schema();
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new BadRequestException('Invalid AI recap request.');
    const input = body as Record<string, unknown>;
    if (Object.keys(input).some(k => !['enabled','language','consent','retry','published'].includes(k))) throw new BadRequestException('Invalid AI recap request.');
    if ('published' in input) {
      if (type !== 'WEBINAR' || typeof input.published !== 'boolean' || Object.keys(input).length !== 1) throw new BadRequestException('Invalid publication request.');
      const current = await this.get(id, userId, type);
      const [webinar] = await this.db.query<{ recapPublished: boolean; endedAt: Date | null }>(`SELECT "recapPublished","endedAt" FROM "Webinar" WHERE "meetingId"=$1`, [id]);
      if (input.published && (current.status !== 'READY' || !webinar?.recapPublished || !webinar.endedAt)) throw new ConflictException('Review the ready summary and publish the ended webinar replay first.');
      await this.db.query(`UPDATE "MeetingAiRecap" SET published=$2,"updatedAt"=now() WHERE "meetingId"=$1`, [id,input.published]);
    } else {
      if (typeof input.enabled !== 'boolean' || !['multi','en','hi'].includes(String(input.language)) || input.enabled && input.consent !== true || 'retry' in input && typeof input.retry !== 'boolean' || input.retry && !input.enabled) throw new BadRequestException('Choose a language and confirm permission to process audio and transcript.');
      await this.db.transaction(async c => {
        // Serialize consent changes and transcript enqueueing on the meeting.
        // Summary completion independently checks consent and its unique run ID.
        await c.query(`SELECT id FROM "Meeting" WHERE id=$1 FOR UPDATE`, [id]);
        const { rows: preferences } = await c.query<Preference>(`SELECT * FROM "MeetingAiRecap" WHERE "meetingId"=$1`,[id]);
        const automatic = !!preferences[0]?.automatic;
        if (automatic && !input.enabled) throw new BadRequestException('Transcript and summary are included automatically for this meeting.');
        const { rows: jobs } = await c.query<Job>(`SELECT s.* FROM "RecordingSummary" s JOIN "Recording" r ON r.id=s."recordingId" WHERE r."meetingId"=$1 AND r."captureKind"=$2 ORDER BY r."createdAt" DESC LIMIT 1`, [id,automatic ? 'AUDIO' : 'VIDEO']);
        const job = jobs[0];
        if (input.retry && (!job || job.status !== 'FAILED' || job.attempts >= 3 || job.updatedAt.getTime() + 60000 > Date.now())) throw new ConflictException('Wait one minute before retrying; at most three summary attempts are allowed.');
        await c.query(`INSERT INTO "MeetingAiRecap" ("meetingId",enabled,language,"requestedBy") VALUES($1,$2,$3,$4)
          ON CONFLICT ("meetingId") DO UPDATE SET enabled=$2,language=$3,"requestedBy"=$4,"consentedAt"=CASE WHEN $2 THEN now() ELSE "MeetingAiRecap"."consentedAt" END,published=false,"updatedAt"=now()`, [id,input.enabled,input.language,userId]);
        if (!input.enabled) {
          // Delete queued/in-flight results; a late response cannot recreate the row.
          await c.query(`DELETE FROM "RecordingSummary" s USING "Recording" r WHERE r.id=s."recordingId" AND r."meetingId"=$1`, [id]);
          await c.query(`DELETE FROM "RecordingTranscript" t USING "Recording" r WHERE r.id=t."recordingId" AND r."meetingId"=$1 AND t.status IN ('QUEUED','PROCESSING')`, [id]);
        } else if (input.retry) {
          const { rows: transcripts } = await c.query<{ status: string; attempts: number; updatedAt: Date }>(`SELECT status,attempts,"updatedAt" FROM "RecordingTranscript" WHERE "recordingId"=$1`,[job.recordingId]);
          const transcript = transcripts[0];
          if (transcript?.status === 'FAILED') {
            if (transcript.attempts >= 5 || transcript.updatedAt.getTime()+60000>Date.now()) throw new ConflictException('Transcription retry is not available yet or its retry limit was reached.');
            await c.query(`UPDATE "RecordingTranscript" SET status='QUEUED',language=$2,"errorCode"=NULL,"runId"=NULL,"startedAt"=NULL,"completedAt"=NULL,"updatedAt"=now() WHERE "recordingId"=$1`,[job.recordingId,input.language]);
          }
          await c.query(`UPDATE "RecordingSummary" SET status='WAITING_TRANSCRIPT',"errorCode"=NULL,"runId"=NULL,"nextAttemptAt"=now(),"updatedAt"=now() WHERE "recordingId"=$1`, [job.recordingId]);
        }
      });
    }
    return this.get(id, userId, type);
  }
  async publicSummary(slug: string) {
    if (!/^[a-z0-9-]{4,160}$/.test(slug)) throw new NotFoundException('Webinar not found.');
    const [row] = await this.db.query<{ content: SummaryResult; partialCapture: boolean }>(`SELECT s.content,r."partialCapture" FROM "Webinar" w JOIN "MeetingAiRecap" p ON p."meetingId"=w."meetingId"
      JOIN "Recording" r ON r.id=w."recapRecordingId" AND r."meetingId"=w."meetingId" JOIN "RecordingSummary" s ON s."recordingId"=r.id
      WHERE w.slug=$1 AND w."endedAt" IS NOT NULL AND w."cancelledAt" IS NULL AND w."recapPublished" AND p.enabled AND p.published AND s.status='READY' AND r.status='READY' AND (r."expiresAt" IS NULL OR r."expiresAt">now())`, [slug]);
    return { content: row?.content || null, partialCapture: row?.partialCapture || false };
  }
  async tick() {
    if (this.running || this.stopped || !this.db.configured) return;
    this.running = true;
    try {
      await this.schema();
      await this.db.query(`DELETE FROM "RecordingSummary" s USING "Recording" r WHERE r.id=s."recordingId" AND (r.status IN ('DELETING','DELETED') OR r."expiresAt"<=now())`);
      await this.db.query(`UPDATE "RecordingSummary" SET status='FAILED',"errorCode"='INTERRUPTED',"runId"=NULL,"updatedAt"=now() WHERE status='PROCESSING' AND "startedAt"<now()-interval '5 minutes'`);
      // Durable READY-state scan catches both webhook and reconciliation completion,
      // and recovers after downtime. Unique recordingId makes enqueue idempotent.
      await this.db.query(`INSERT INTO "RecordingSummary" ("recordingId") SELECT r.id FROM "Recording" r JOIN "MeetingAiRecap" p ON p."meetingId"=r."meetingId" WHERE p.enabled AND r."captureKind"=CASE WHEN p.automatic THEN 'AUDIO' ELSE 'VIDEO' END AND r.status='READY' AND (r."expiresAt" IS NULL OR r."expiresAt">now()) ON CONFLICT DO NOTHING`);
      const waiting = await this.db.query<{ recordingId: string; requestedBy: string; language: string; meetingType: Scope; meetingId: string }>(`SELECT s."recordingId",p."requestedBy",p.language,m."meetingType",m.id AS "meetingId" FROM "RecordingSummary" s JOIN "Recording" r ON r.id=s."recordingId" JOIN "Meeting" m ON m.id=r."meetingId" JOIN "MeetingAiRecap" p ON p."meetingId"=m.id WHERE p.enabled AND s.status='WAITING_TRANSCRIPT' AND r.status='READY' AND (r."expiresAt" IS NULL OR r."expiresAt">now()) ORDER BY s."createdAt" LIMIT 10`);
      for (const item of waiting) {
        try {
          const transcript = await this.transcription.get(item.recordingId,item.requestedBy,item.meetingType);
          if (transcript.status === 'FAILED') {
            await this.db.query(`UPDATE "RecordingSummary" SET status='FAILED',"errorCode"='TRANSCRIPTION_FAILED',"updatedAt"=now() WHERE "recordingId"=$1 AND status='WAITING_TRANSCRIPT'`,[item.recordingId]);
          } else if (transcript.status === 'NOT_STARTED') {
            // Recheck consent under the parent lock before creating a transcript job.
            await this.db.transaction(async c => {
              await c.query(`SELECT id FROM "Meeting" WHERE id=$1 FOR UPDATE`,[item.meetingId]);
              const { rows } = await c.query<Preference>(`SELECT * FROM "MeetingAiRecap" WHERE "meetingId"=$1 AND enabled`,[item.meetingId]);
              if (!rows[0]) return;
              const { rows: recordings } = await c.query<{ durationSeconds: number; sizeBytes: string }>(`SELECT "durationSeconds","sizeBytes" FROM "Recording" WHERE id=$1 AND status='READY' AND ("expiresAt" IS NULL OR "expiresAt">now()) FOR UPDATE`,[item.recordingId]);
              const recording = recordings[0];
              if (!recording) throw new ConflictException('Recording is unavailable.');
              if (!recording.durationSeconds || recording.durationSeconds>14400 || Number(recording.sizeBytes)>1000000000) throw new SummaryFailure('RECORDING_LIMIT');
              await c.query(`INSERT INTO "RecordingTranscript" ("recordingId","requestedBy",language) VALUES($1,$2,$3) ON CONFLICT DO NOTHING`,[item.recordingId,item.requestedBy,rows[0].language]);
            });
          } else if (transcript.status === 'READY' || transcript.status === 'NO_SPEECH') {
            const meaningful = meaningfulTranscript(transcript.text) && transcript.segments.some(segment => meaningfulTranscript(segment.text));
            await this.db.query(`UPDATE "RecordingSummary" SET status=$2,"errorCode"=NULL,"updatedAt"=now(),"completedAt"=CASE WHEN $2='NO_SPEECH' THEN now() ELSE NULL END WHERE "recordingId"=$1 AND status='WAITING_TRANSCRIPT'`,[item.recordingId,meaningful?'QUEUED':'NO_SPEECH']);
          }
        } catch (error) {
          // A temporary database/schema outage has not spent a provider attempt.
          if (error instanceof ServiceUnavailableException) continue;
          await this.db.query(`UPDATE "RecordingSummary" SET status='FAILED',"errorCode"=$2,"updatedAt"=now() WHERE "recordingId"=$1 AND status='WAITING_TRANSCRIPT'`,[item.recordingId,error instanceof SummaryFailure ? error.code : 'TRANSCRIPTION_FAILED']);
        }
      }
      if (!this.summaries.configured) {
        await this.db.query(`UPDATE "RecordingSummary" SET status='FAILED',"errorCode"='NOT_CONFIGURED',"updatedAt"=now() WHERE status IN ('QUEUED','RETRY_WAIT')`);
        return;
      }
      const runId = randomUUID();
      const [job] = await this.db.query<Job>(`UPDATE "RecordingSummary" SET status='PROCESSING',"runId"=$1,"startedAt"=now(),"updatedAt"=now(),attempts=attempts+1,model=$2 WHERE "recordingId"=(SELECT s."recordingId" FROM "RecordingSummary" s JOIN "Recording" r ON r.id=s."recordingId" JOIN "MeetingAiRecap" p ON p."meetingId"=r."meetingId" JOIN "RecordingTranscript" t ON t."recordingId"=r.id WHERE s.status IN ('QUEUED','RETRY_WAIT') AND s.attempts<3 AND s."nextAttemptAt"<=now() AND p.enabled AND t.status='READY' AND r.status='READY' AND (r."expiresAt" IS NULL OR r."expiresAt">now()) ORDER BY s."createdAt" LIMIT 1 FOR UPDATE OF s SKIP LOCKED) RETURNING *`,[runId,this.summaries.model]);
      if (!job) return;
      try {
        const [transcript] = await this.db.query<{ segments: TranscriptSegment[] }>(`SELECT t.segments FROM "RecordingTranscript" t JOIN "Recording" r ON r.id=t."recordingId" JOIN "MeetingAiRecap" p ON p."meetingId"=r."meetingId" WHERE t."recordingId"=$1 AND t.status='READY' AND p.enabled`,[job.recordingId]);
        if (!transcript) throw new SummaryFailure('INTERRUPTED');
        if (!transcript.segments.some(segment => meaningfulTranscript(segment.text))) {
          await this.db.query(`UPDATE "RecordingSummary" SET status='NO_SPEECH',"errorCode"=NULL,"runId"=NULL,"completedAt"=now(),"updatedAt"=now() WHERE "recordingId"=$1 AND "runId"=$2`, [job.recordingId,runId]);
          return;
        }
        const result = await this.summaries.summarize(transcript.segments,this.abort.signal);
        await this.db.query(`UPDATE "RecordingSummary" s SET status='READY',content=$3::jsonb,"errorCode"=NULL,"runId"=NULL,"completedAt"=now(),"updatedAt"=now() FROM "Recording" r,"MeetingAiRecap" p WHERE s."recordingId"=$1 AND s."runId"=$2 AND s.status='PROCESSING' AND r.id=s."recordingId" AND p."meetingId"=r."meetingId" AND p.enabled AND r.status='READY' AND (r."expiresAt" IS NULL OR r."expiresAt">now())`,[job.recordingId,runId,JSON.stringify(result)]);
      } catch (error) {
        const code = error instanceof SummaryFailure ? error.code : 'INTERRUPTED';
        const retry = code === 'PROVIDER_LIMIT' && job.attempts < 3;
        await this.db.query(`UPDATE "RecordingSummary" SET status=$3,"errorCode"=$4,"runId"=NULL,"updatedAt"=now(),"nextAttemptAt"=now()+($5 * interval '1 second') WHERE "recordingId"=$1 AND "runId"=$2 AND status='PROCESSING'`,[job.recordingId,runId,retry?'RETRY_WAIT':'FAILED',code,job.attempts===1?60:300]);
      }
    } catch { /* Persisted jobs survive outages. Never log audio, transcript or credentials. */ }
    finally { this.running = false; }
  }
  onModuleInit() { this.timer=backgroundTimer(()=>this.tick(),5000); }
  onModuleDestroy() { this.stopped=true;clearInterval(this.timer);this.abort.abort(); }
}
