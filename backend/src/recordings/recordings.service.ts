import { BadRequestException, ConflictException, ForbiddenException, HttpException, Injectable, NotFoundException, OnModuleDestroy, OnModuleInit, ServiceUnavailableException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { backgroundTimer } from '../common/background-timer';
import { EgressInfo, EgressStatus, TrackType, TrackSource, ParticipantInfo } from 'livekit-server-sdk';
import { RecordingDatabase } from './recording-database.service';
import { B2StorageService } from './b2-storage.service';
import { LiveKitRecordingService, recordingOptions } from './livekit-recording.service';
import { RecordingRow, recordingAccess, recordingDto, recordingSelect } from './recording-types';

const pending = ['STARTING', 'RECORDING', 'PROCESSING'];
export function requireUuid(value: string) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) throw new BadRequestException('Invalid recording or meeting identifier.');
}
export function outputFiles(info: EgressInfo) {
  // Single-file Egress responses can use result.file instead of fileResults.
  // Both are part of the SDK protocol and may arrive via polling or webhooks.
  return [...info.fileResults, ...(info.result.case === 'file' ? [info.result.value] : [])];
}
export function outputKeys(info: EgressInfo) {
  const keys = outputFiles(info).map(file => file.filename);
  if (info.request.case === 'roomComposite') keys.push(...info.request.value.fileOutputs.map(file => file.filepath));
  return keys;
}
export function captureFailure(info: EgressInfo, kind: 'VIDEO' | 'AUDIO') {
  // Audio-only Egress waits for incoming audio packets. Ending a silent room
  // before that gate opens creates no file; it is not a transcription failure.
  // Do not apply this explanation to browser/template or upload failures.
  const request = info.request.case === 'roomComposite' ? info.request.value : null;
  return kind === 'AUDIO' && request?.audioOnly && !request.layout && !request.customBaseUrl
    && info.status === EgressStatus.EGRESS_ABORTED && info.errorCode === 412
    && info.error === 'Start signal not received' && !outputFiles(info).length
    ? 'CAPTURE_NO_AUDIO' : 'CAPTURE_FAILED';
}
export function activeMicrophones(people: ParticipantInfo[]) {
  return people.filter(person => person.kind !== 2 && !person.permission?.recorder &&
    person.tracks.some(track => track.type === TrackType.AUDIO && track.source === TrackSource.MICROPHONE && !track.muted)).map(person => person.identity);
}

@Injectable()
export class RecordingsService implements OnModuleInit, OnModuleDestroy {
  private timer?: ReturnType<typeof setInterval>;
  private reconciling = false;
  constructor(private readonly db: RecordingDatabase, private readonly storage: B2StorageService, private readonly livekit: LiveKitRecordingService) {}

  async microphoneObserved(roomName: string, identities: string[]) {
    if (!identities.length) return;
    await this.db.transaction(async client => {
      const { rows } = await client.query<{ id: string; endedAt: Date | null }>(`UPDATE "Meeting" SET "microphoneActiveAt"=now() WHERE "roomName"=$1 AND "meetingType"='MEETING' RETURNING id,"endedAt"`, [roomName]);
      if (!rows[0]) return;
      await client.query(`UPDATE "MeetingParticipant" SET "microphoneActiveAt"=now() WHERE "meetingId"=$1 AND "userId"=ANY($2::text[])`, [rows[0].id, identities]);
      // Late positive evidence must not leave a misleading empty-capture result.
      if (rows[0].endedAt) await client.query(`UPDATE "Recording" SET status='FAILED',"errorCode"='CAPTURE_FAILED',"updatedAt"=now() WHERE "meetingId"=$1 AND "captureKind"='AUDIO' AND status='NO_AUDIO'`, [rows[0].id]);
    });
  }

  async finalizeAudioObservations(meetingId?: string) {
    // An empty recorder may have stopped before a brief final unmute. Once the
    // meeting ends it cannot be rearmed, and the missing audio is not silence.
    await this.db.query(`UPDATE "Recording" r SET status='FAILED',"errorCode"='CAPTURE_FAILED',"updatedAt"=now()
      FROM "Meeting" m WHERE m.id=r."meetingId" AND m."endedAt" IS NOT NULL AND m."microphoneActiveAt" IS NOT NULL
      AND r."captureKind"='AUDIO' AND r.status='NO_AUDIO' AND ($1::uuid IS NULL OR m.id=$1)`, [meetingId ?? null]);
  }

  async list(userId: string, limitText = '20', cursor?: string, scope = 'all', view = 'all') {
    if (typeof limitText !== 'string' || !/^\d+$/.test(limitText) || Number(limitText) < 1 || Number(limitText) > 50 || !['all', 'hosted', 'shared'].includes(scope) || !['all','recaps','videos'].includes(view)) throw new BadRequestException('Invalid recording list parameters.');
    if (cursor) { if (typeof cursor !== 'string') throw new BadRequestException('Invalid cursor.'); requireUuid(cursor); }
    const limit = Number(limitText);
    const rows = await this.db.query<RecordingRow>(`${recordingSelect} WHERE m."meetingType"='MEETING' AND ${recordingAccess} AND r.status != 'DELETED'
      AND ($2::uuid IS NULL OR (r."createdAt",r.id) < (SELECT "createdAt",id FROM "Recording" WHERE id=$2::uuid))
      AND ($3 = 'all' OR ($3 = 'hosted' AND r."ownerId" = $1) OR ($3 = 'shared' AND r."ownerId" != $1))
      AND ($5 = 'all' OR ($5 = 'videos' AND r."captureKind"='VIDEO') OR ($5 = 'recaps' AND
        (r."captureKind"='AUDIO' OR EXISTS(SELECT 1 FROM "MeetingAiRecap" p WHERE p."meetingId"=m.id AND p.enabled AND NOT p.automatic))))
      ORDER BY r."createdAt" DESC, r.id DESC LIMIT $4`, [userId, cursor ?? null, scope, limit + 1, view]);
    const last = rows[limit - 1];
    return { items: rows.slice(0, limit).map(row => recordingDto(row, userId)), nextCursor: rows.length > limit ? last.id : null };
  }
  async accessible(id: string, userId: string, type: 'MEETING' | 'WEBINAR' = 'MEETING') {
    requireUuid(id);
    const [row] = await this.db.query<RecordingRow>(`${recordingSelect} WHERE ${recordingAccess} AND r.id = $2::uuid AND m."meetingType"=$3`, [userId, id, type]);
    if (!row) throw new NotFoundException('Recording not found or not shared with you.');
    return row;
  }
  async sharing(meetingId: string, userId: string, input?: unknown) {
    requireUuid(meetingId);
    if (input !== undefined && (!input || typeof input !== 'object' || Array.isArray(input)
      || Object.keys(input).some(key => !['recapAudience', 'allowDownloads'].includes(key))
      || !['HOST', 'JOINED'].includes((input as { recapAudience: string }).recapAudience)
      || typeof (input as { allowDownloads: unknown }).allowDownloads !== 'boolean')) {
      throw new BadRequestException('Choose who can access this meeting and whether video and transcript downloads are allowed.');
    }
    return this.db.transaction(async client => {
      // The same meeting lock is used by participant removal and board access.
      const { rows } = await client.query<{ recapAudience: 'HOST' | 'JOINED'; allowDownloads: boolean }>(
        `SELECT "recapAudience","allowDownloads" FROM "Meeting" WHERE id=$1 AND "ownerId"=$2 AND "meetingType"='MEETING' FOR UPDATE`, [meetingId, userId]);
      if (!rows[0]) throw new NotFoundException('Meeting not found or you are not its host.');
      if (input === undefined) return rows[0];
      const settings = input as { recapAudience: 'HOST' | 'JOINED'; allowDownloads: boolean };
      await client.query(`UPDATE "Meeting" SET "recapAudience"=$3,"allowDownloads"=$4 WHERE id=$1 AND "ownerId"=$2 AND "meetingType"='MEETING'`,
        [meetingId, userId, settings.recapAudience, settings.allowDownloads]);
      return settings;
    });
  }
  async link(id: string, userId: string, download: boolean) {
    const row = await this.accessible(id, userId);
    if (row.captureKind === 'AUDIO') throw new NotFoundException('This audio is used for meeting notes. Open its transcript or summary.');
    if (row.status !== 'READY' || (row.expiresAt && row.expiresAt.getTime() <= Date.now())) throw new ConflictException('This recording is not available for playback.');
    if (download && row.ownerId !== userId && !row.allowDownloads) throw new ForbiddenException('The host has disabled downloads.');
    return this.storage.signedUrl(row.objectKey, row.versionId, download);
  }
  async remove(id: string, userId: string) {
    const row = await this.accessible(id, userId);
    if (row.ownerId !== userId) throw new ForbiddenException('Only the recording owner can delete it.');
    if (row.status === 'DELETED') return { deleted: true };
    if (pending.includes(row.status) || row.captureKind === 'AUDIO' && !row.endedAt) throw new ConflictException('Wait for the meeting and processing to finish before deleting.');
    await this.db.query(`UPDATE "Recording" SET status = 'DELETING', "updatedAt" = now() WHERE id = $1`, [id]);
    await this.storage.remove(row.objectKey);
    await this.db.query(`UPDATE "Recording" SET status = 'DELETED', "sizeBytes" = 0, "updatedAt" = now() WHERE id = $1`, [id]);
    return { deleted: true };
  }
  async storageBytes(userId: string, includeWebinars = false) {
    if (!this.db.configured) return null;
    const [row] = await this.db.query<{ bytes: string }>(`SELECT COALESCE(SUM(r."sizeBytes"),0)::text AS bytes FROM "Recording" r JOIN "Meeting" m ON m.id=r."meetingId" WHERE r."ownerId" = $1 AND r.status != 'DELETED' AND ($2 OR m."meetingType"='MEETING')`, [userId,includeWebinars]);
    return Number(row.bytes);
  }

  async start(meetingId: string, userId: string, requestKey?: string) {
    if (requestKey !== undefined) requireUuid(requestKey);
    return this.startForType(meetingId,userId,'MEETING','VIDEO',requestKey);
  }
  async startWebinar(meetingId: string, userId: string) { return this.startForType(meetingId,userId,'WEBINAR'); }
  async ensureAudio(meetingId: string, userId: string) {
    try { return await this.startForType(meetingId,userId,'MEETING','AUDIO'); }
    catch (error) {
      // A failed preflight must also be visible in AI Recap; never call it silence.
      if (!(error instanceof HttpException) || error instanceof ServiceUnavailableException || error instanceof ConflictException && error.message.includes('storage allowance')) await this.db.query(`INSERT INTO "Recording" (id,"meetingId","ownerId","objectKey","captureKind",status,"errorCode")
        SELECT $1,id,"ownerId",$2,'AUDIO','FAILED','CAPTURE_SETUP_FAILED' FROM "Meeting" WHERE id=$3 AND "ownerId"=$4 AND "endedAt" IS NULL ON CONFLICT DO NOTHING`,
        [randomUUID(), `recordings/${meetingId}/${randomUUID()}.ogg`, meetingId, userId]);
      throw error;
    }
  }
  private async startForType(meetingId: string, userId: string, type: 'MEETING' | 'WEBINAR', kind: 'VIDEO' | 'AUDIO' = 'VIDEO', requestKey?: string) {
    requireUuid(meetingId);
    const [meeting] = await this.db.query<{ roomName: string; recordingEnabled: boolean; recordingNoticeAt: Date | null; startedAt: Date | null; endedAt: Date | null }>(
      `SELECT * FROM "Meeting" WHERE id = $1 AND "ownerId" = $2 AND "meetingType"=$3`, [meetingId, userId,type]);
    if (!meeting) throw new NotFoundException('Hosted meeting not found.');
    if (!meeting.startedAt || meeting.endedAt) throw new ConflictException('Capture requires an active meeting.');
    if (kind === 'VIDEO' && (!meeting.recordingEnabled || !meeting.recordingNoticeAt)) throw new ConflictException('Recording requires host permission and participant notice.');
    if (kind === 'AUDIO') {
      const [pref] = await this.db.query<{ enabled: boolean }>(`SELECT enabled FROM "MeetingAiRecap" WHERE "meetingId"=$1 AND automatic`, [meetingId]);
      if (!pref?.enabled) throw new ConflictException('Automatic meeting notes have not been initialized.');
    }
    // A request key replays the same result even after that video has finished.
    // Calls without one retain the legacy one-video behavior for webinars.
    const [existing] = await this.db.query<RecordingRow>(`${recordingSelect} WHERE r."meetingId"=$1 AND r."captureKind"=$2
      AND ($3::uuid IS NULL OR r."requestKey"=$3 OR r.status IN ('STARTING','RECORDING','PROCESSING'))
      ORDER BY (r."requestKey"=$3) DESC NULLS LAST,r."createdAt" DESC LIMIT 1`, [meetingId,kind,requestKey ?? null]);
    let micActive = false;
    if (kind === 'AUDIO' && this.livekit.configured) {
      const people = await this.livekit.participants(meeting.roomName);
      const identities = activeMicrophones(people);
      micActive = identities.length > 0;
      await this.microphoneObserved(meeting.roomName, identities);
    }
    // A confirmed empty Egress can be rearmed if somebody unmutes later. Never
    // restart a failed/uncertain audio capture or run two recorders concurrently.
    const rearm = kind === 'AUDIO' && existing?.status === 'NO_AUDIO' && micActive;
    if (existing && !rearm && !(kind === 'VIDEO' && existing.status === 'FAILED' && existing.errorCode === 'CAPTURE_REJECTED' && !existing.egressId)) return recordingDto(existing,userId);
    if (!this.livekit.configured) throw new ServiceUnavailableException('LiveKit Egress is not configured.');
    if (kind === 'VIDEO') recordingOptions(); // A video template failure must not stop audio notes.
    if (kind === 'AUDIO' && !rearm && !await this.livekit.hostConnected(meeting.roomName,userId)) throw new ConflictException('Waiting for the host to connect before starting meeting notes.');
    const quota=Number(process.env.RECORDING_STORAGE_QUOTA_BYTES||0);
    if(quota>0 && (await this.storageBytes(userId,true)??0)>=quota) throw new ConflictException('Your recording storage allowance has been reached. Delete recordings before starting another capture.');
    await this.storage.assertPrivate();
    const id = randomUUID();
    const key = `recordings/${meetingId}/${id}.${kind === 'AUDIO' ? 'ogg' : 'mp4'}`;
    // Serialize claims with meeting end, then release the lock before Egress IO.
    // Partial unique indexes also prevent two API/worker instances claiming capture.
    const inserted = await this.db.transaction(async client => {
      const { rows: active } = await client.query(`SELECT id FROM "Meeting" WHERE id=$1 AND "endedAt" IS NULL FOR UPDATE`,[meetingId]);
      if (!active.length) throw new ConflictException('This meeting has ended.');
      if (rearm) return (await client.query<{id:string}>(`UPDATE "Recording" SET status='STARTING',"egressId"=NULL,"objectKey"=$2,"errorCode"=NULL,"updatedAt"=now() WHERE id=$1 AND status='NO_AUDIO' RETURNING id`, [existing!.id,key])).rows;
      if (existing) return (await client.query<{id:string}>(`UPDATE "Recording" SET status='STARTING',"errorCode"=NULL,"updatedAt"=now() WHERE id=$1 AND status='FAILED' AND "errorCode"='CAPTURE_REJECTED' AND "egressId" IS NULL RETURNING id`,[existing.id])).rows;
      return (await client.query<{id:string}>(`INSERT INTO "Recording" (id,"meetingId","ownerId","objectKey","captureKind","requestKey") VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING id`,[id,meetingId,userId,key,kind,requestKey ?? null])).rows;
    });
    if (inserted.length) {
      const captureId=inserted[0].id;
      try {
        const info = kind === 'AUDIO'
          ? await this.livekit.startAudio(meeting.roomName, rearm ? key : existing?.objectKey || key)
          : await this.livekit.start(meeting.roomName, existing?.objectKey || key);
        if (info.egressId && info.roomName === meeting.roomName) await this.db.query(`UPDATE "Recording" SET "egressId"=$2 WHERE id=$1 AND "egressId" IS NULL`,[captureId,info.egressId]);
        await this.applyEgress(info);
        // Meeting end may have raced the network call, before egressId was known.
        const [ended] = await this.db.query<{ endedAt: Date | null }>(`SELECT "endedAt" FROM "Meeting" WHERE id=$1`,[meetingId]);
        if (ended?.endedAt && info.egressId && [EgressStatus.EGRESS_STARTING,EgressStatus.EGRESS_ACTIVE].includes(info.status)) await this.applyEgress(await this.livekit.stop(info.egressId));
      }
      catch (cause) {
        const code = cause && typeof cause === 'object' && 'code' in cause ? cause.code : null;
        if (['permission_denied', 'unauthenticated', 'invalid_argument', 'not_found', 'failed_precondition', 'unimplemented'].includes(String(code))) {
          await this.db.query(`UPDATE "Recording" SET status='FAILED', "errorCode"='CAPTURE_REJECTED', "updatedAt"=now() WHERE id=$1 AND status='STARTING' AND "egressId" IS NULL`, [captureId]);
        }
        // A timeout does not prove that LiveKit rejected the job. Reconcile by
        // the persisted random output key; never start another job on retry.
      }
    }
    const [row] = await this.db.query<RecordingRow>(`${recordingSelect} WHERE r."meetingId"=$1 AND r."captureKind"=$2 ORDER BY (r."requestKey"=$3) DESC NULLS LAST,r."createdAt" DESC LIMIT 1`, [meetingId,kind,requestKey ?? null]);
    return recordingDto(row, userId);
  }
  async stop(id: string, userId: string) { return this.stopForType(id,userId,'MEETING'); }
  async finish(id: string, userId: string) { return this.stopForType(id,userId,'MEETING',true); }
  async stopWebinar(id: string, userId: string) { return this.stopForType(id,userId,'WEBINAR'); }
  private async stopForType(id: string, userId: string,type:'MEETING'|'WEBINAR', ending = false) {
    const row = await this.accessible(id, userId,type);
    if (row.ownerId !== userId) throw new ForbiddenException('Only the host can stop recording.');
    if (row.captureKind === 'AUDIO' && (!ending || !row.endedAt)) throw new ConflictException('Meeting audio finishes when the meeting ends. The recording button controls video only.');
    if (!pending.includes(row.status) || row.status === 'PROCESSING') return recordingDto(row, userId);
    if (!row.egressId) throw new ConflictException('Recording is still starting. Please retry shortly.');
    try { const info = await this.livekit.stop(row.egressId); await this.applyEgress(info); }
    catch { throw new ServiceUnavailableException('LiveKit could not confirm the stop request. Please retry.'); }
    await this.db.query(`UPDATE "Recording" SET status = 'PROCESSING', "updatedAt" = now() WHERE id = $1 AND status IN ('STARTING','RECORDING')`, [id]);
    const latest=await this.accessible(id,userId,type);
    await this.livekit.updateRoomMetadata(row.roomName, row.captureKind === 'AUDIO' ? { audioCaptureStatus: latest.status } : { recording: false, status: latest.status });
    return recordingDto(latest,userId);
  }

  async applyEgress(info: EgressInfo, eventId?: string) {
    if (!info.egressId || !info.roomName) return;
    const terminal = [EgressStatus.EGRESS_COMPLETE, EgressStatus.EGRESS_LIMIT_REACHED, EgressStatus.EGRESS_FAILED, EgressStatus.EGRESS_ABORTED].includes(info.status);
    // Storage verification can take seconds. Do it before acquiring a database
    // connection/row lock, then recheck the recording under the lock below.
    let verified: { id: string; objectKey: string; bytes: number; duration: number; versionId: string | null } | undefined;
    if ([EgressStatus.EGRESS_COMPLETE, EgressStatus.EGRESS_LIMIT_REACHED].includes(info.status)) {
      const [candidate] = await this.db.query<RecordingRow>(`${recordingSelect} WHERE m."roomName"=$1
        AND (r."egressId"=$2 OR (r."egressId" IS NULL AND r."objectKey"=ANY($3::text[])))`, [info.roomName,info.egressId,outputKeys(info)]);
      if (!candidate || !pending.includes(candidate.status)) return;
      const file = outputFiles(info).find(file => file.filename === candidate.objectKey);
      if (file) {
        try {
          const object = await this.storage.inspect(candidate.objectKey);
          if (file.size <= 0n || BigInt(object.bytes) !== file.size || file.duration <= 0n) throw new Error('Incomplete output');
          verified = { id: candidate.id, objectKey: candidate.objectKey, bytes: object.bytes, duration: Number(file.duration)/1e9, versionId: object.versionId };
        } catch {
          // Give storage a short consistency window; repeated failures are real
          // failures, not silence or an indefinitely "Processing" meeting.
          await this.db.query(`UPDATE "Recording" SET status=CASE WHEN "errorCode"='STORAGE_VERIFICATION_FAILED' AND "updatedAt"<now()-interval '2 minutes' THEN 'FAILED' ELSE 'PROCESSING' END,
            "updatedAt"=CASE WHEN "errorCode"='STORAGE_VERIFICATION_FAILED' THEN "updatedAt" ELSE now() END,"errorCode"='STORAGE_VERIFICATION_FAILED'
            WHERE id=$1 AND status IN ('STARTING','RECORDING','PROCESSING')`, [candidate.id]);
          throw new ServiceUnavailableException('Recording output could not be verified.');
        }
      }
    }
    const metadata = await this.db.transaction(async client => {
      // Match the meeting-before-recording lock order used by mic observations
      // and capture startup, so a concurrent observation cannot be missed.
      await client.query(`SELECT id FROM "Meeting" WHERE "roomName"=$1 FOR UPDATE`, [info.roomName]);
      const { rows } = await client.query<RecordingRow>(`${recordingSelect} WHERE m."roomName" = $1
        AND (r."egressId" = $2 OR (r."egressId" IS NULL AND r."objectKey" = ANY($3::text[]))) FOR UPDATE OF r`, [info.roomName, info.egressId, outputKeys(info)]);
      const row = rows[0];
      if (!row) return; // Never create metadata from an unsolicited webhook.
      if (eventId) {
        const claimed = await client.query(`INSERT INTO "RecordingWebhook" (id) VALUES ($1) ON CONFLICT DO NOTHING RETURNING id`, [eventId]);
        if (!claimed.rowCount) return;
      }
      if (!pending.includes(row.status)) return; // Terminal events cannot regress.
      let status = info.status === EgressStatus.EGRESS_ACTIVE ? 'RECORDING' : info.status === EgressStatus.EGRESS_ENDING ? 'PROCESSING' : 'STARTING';
      let bytes = 0, duration: number | null = null, version: string | null = null, error: string | null = null;
      if (terminal) {
        const file = outputFiles(info).find(file => file.filename === row.objectKey);
        if (file && [EgressStatus.EGRESS_COMPLETE, EgressStatus.EGRESS_LIMIT_REACHED].includes(info.status)) {
          if (!verified || verified.id !== row.id || verified.objectKey !== row.objectKey) throw new ServiceUnavailableException('Recording output verification needs another check.');
          bytes = verified.bytes; version = verified.versionId; duration = verified.duration;
          status = 'READY';
        } else {
          status = 'FAILED'; error = captureFailure(info, row.captureKind);
          if (error === 'CAPTURE_NO_AUDIO') {
            const { rows: observations } = await client.query<{ microphoneActiveAt: Date | null }>(`SELECT "microphoneActiveAt" FROM "Meeting" WHERE id=$1`, [row.meetingId]);
            if (!observations[0]?.microphoneActiveAt && !row.errorCode) { status = 'NO_AUDIO'; error = null; }
            else error = 'CAPTURE_FAILED';
          }
        }
      }
      if (!terminal && pending.indexOf(status) < pending.indexOf(row.status)) status = row.status;
      await client.query(`UPDATE "Recording" SET "egressId"=$2, status=$3, "sizeBytes"=$4, "durationSeconds"=$5,
        "versionId"=$6, "errorCode"=$7, "partialCapture"=$8, "updatedAt"=now() WHERE id=$1`,
        [row.id, info.egressId, status, bytes, duration, version, error, info.status === EgressStatus.EGRESS_LIMIT_REACHED]);
      return row.captureKind === 'AUDIO'
        ? { audioCaptureStatus: status }
        : { recording: status === 'RECORDING', status, egressId: info.egressId };
    });
    // A slow room metadata request must never hold up dashboard database reads.
    if (metadata) await this.livekit.updateRoomMetadata(info.roomName, metadata);
  }

  async webinarPlayback(id:string, ownerId:string) {
    const row=await this.accessible(id,ownerId,'WEBINAR');
    if(row.status!=='READY' || (row.expiresAt && row.expiresAt.getTime()<=Date.now())) throw new ConflictException('Recording is not ready.');
    return this.storage.signedUrl(row.objectKey,row.versionId,false);
  }
  async roomFinished(roomName: string) {
    // Called only after LiveKit verifies the signed room_finished webhook.
    await this.db.query(`UPDATE "Meeting" SET "endedAt" = COALESCE("endedAt", now()) WHERE "roomName" = $1 AND "meetingType"='MEETING'`, [roomName]);
    await this.finalizeAudioObservations();
    await this.reconcile();
  }

  // Backstop for lost webhooks and ambiguous start responses. No credentials,
  // provider payloads or private recording URLs are written to logs.
  async reconcile() {
    if (this.reconciling || !this.db.configured || !this.livekit.configured) return;
    this.reconciling = true;
    try {
      await this.finalizeAudioObservations();
      // Recover a missed connected request/webhook without depending on a browser.
      const meetings = await this.db.query<{ id: string; ownerId: string }>(`SELECT m.id,m."ownerId" FROM "Meeting" m
        JOIN "MeetingAiRecap" p ON p."meetingId"=m.id
        LEFT JOIN "Recording" r ON r."meetingId"=m.id AND r."captureKind"='AUDIO'
        WHERE m."meetingType"='MEETING' AND p.automatic AND p.enabled AND m."startedAt" IS NOT NULL
        AND m."endedAt" IS NULL AND m."cancelledAt" IS NULL AND (m."expiresAt" IS NULL OR m."expiresAt">now())
        AND (r.id IS NULL OR r.status='NO_AUDIO')
        ORDER BY m."startedAt" DESC LIMIT 10`);
      for (const meeting of meetings) { try { await this.ensureAudio(meeting.id,meeting.ownerId); } catch { /* The host may not have connected yet. */ } }
      const rows = await this.db.query<RecordingRow>(`${recordingSelect} WHERE r.status IN ('STARTING','RECORDING','PROCESSING') ORDER BY r."updatedAt" LIMIT 25`);
      for (const row of rows) {
        try {
          if (row.captureKind === 'AUDIO' && !row.endedAt) await this.microphoneObserved(row.roomName, activeMicrophones(await this.livekit.participants(row.roomName)));
          const jobs = await this.livekit.list(row.roomName);
          const job = jobs.find(job => job.egressId === row.egressId || outputKeys(job).includes(row.objectKey));
          if (job) {
            if (row.endedAt && [EgressStatus.EGRESS_STARTING, EgressStatus.EGRESS_ACTIVE].includes(job.status)) await this.livekit.stop(job.egressId);
            await this.applyEgress(job);
          } else if (!row.egressId && row.status === 'STARTING') {
            // Absence is not proof of rejection: preserve reconciliation and do
            // not allow a second job after an ambiguous network timeout.
            await this.db.query(`UPDATE "Recording" SET "errorCode"='START_UNCONFIRMED' WHERE id=$1 AND status='STARTING' AND "egressId" IS NULL AND "updatedAt"<now()-interval '2 minutes'`,[row.id]);
          } else {
            // A missing list result can mean expired provider history, not a
            // failed capture. Preserve the job for a late verified completion.
            await this.db.query(`UPDATE "Recording" SET "errorCode"='CAPTURE_STATUS_UNCONFIRMED'
              WHERE id=$1 AND status IN ('STARTING','RECORDING','PROCESSING')
              AND "updatedAt"<now()-interval '2 minutes'
              AND "errorCode" IS DISTINCT FROM 'CAPTURE_STATUS_UNCONFIRMED'`,[row.id]);
          }
        } catch { /* Leave the job pending; retry next cycle. */ }
      }
    } catch { /* A disconnected database must not crash the API. */ }
    finally { this.reconciling = false; }
  }
  onModuleInit() { this.timer = backgroundTimer(() => this.reconcile(), 30000); }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }
}
