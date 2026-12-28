import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, OnModuleDestroy, OnModuleInit, ServiceUnavailableException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { backgroundTimer } from '../common/background-timer';
import { EgressInfo, EgressStatus } from 'livekit-server-sdk';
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

@Injectable()
export class RecordingsService implements OnModuleInit, OnModuleDestroy {
  private timer?: ReturnType<typeof setInterval>;
  private reconciling = false;
  constructor(private readonly db: RecordingDatabase, private readonly storage: B2StorageService, private readonly livekit: LiveKitRecordingService) {}

  async list(userId: string, limitText = '20', cursor?: string, scope = 'all') {
    if (typeof limitText !== 'string' || !/^\d+$/.test(limitText) || Number(limitText) < 1 || Number(limitText) > 50 || !['all', 'hosted', 'shared'].includes(scope)) throw new BadRequestException('Invalid recording list parameters.');
    if (cursor) { if (typeof cursor !== 'string') throw new BadRequestException('Invalid cursor.'); requireUuid(cursor); }
    const limit = Number(limitText);
    const rows = await this.db.query<RecordingRow>(`${recordingSelect} WHERE m."meetingType"='MEETING' AND ${recordingAccess} AND r.status != 'DELETED'
      AND ($2::uuid IS NULL OR (r."createdAt",r.id) < (SELECT "createdAt",id FROM "Recording" WHERE id=$2::uuid))
      AND ($3 = 'all' OR ($3 = 'hosted' AND r."ownerId" = $1) OR ($3 = 'shared' AND r."ownerId" != $1))
      ORDER BY r."createdAt" DESC, r.id DESC LIMIT $4`, [userId, cursor ?? null, scope, limit + 1]);
    const last = rows[limit - 1];
    return { items: rows.slice(0, limit).map(row => recordingDto(row, userId)), nextCursor: rows.length > limit ? last.id : null };
  }
  async accessible(id: string, userId: string, type: 'MEETING' | 'WEBINAR' = 'MEETING') {
    requireUuid(id);
    const [row] = await this.db.query<RecordingRow>(`${recordingSelect} WHERE ${recordingAccess} AND r.id = $2::uuid AND m."meetingType"=$3`, [userId, id, type]);
    if (!row) throw new NotFoundException('Recording not found or not shared with you.');
    return row;
  }
  async link(id: string, userId: string, download: boolean) {
    const row = await this.accessible(id, userId);
    if (row.status !== 'READY' || (row.expiresAt && row.expiresAt.getTime() <= Date.now())) throw new ConflictException('This recording is not available for playback.');
    if (download && row.ownerId !== userId && !row.allowDownloads) throw new ForbiddenException('The host has disabled downloads.');
    return this.storage.signedUrl(row.objectKey, row.versionId, download);
  }
  async remove(id: string, userId: string) {
    const row = await this.accessible(id, userId);
    if (row.ownerId !== userId) throw new ForbiddenException('Only the recording owner can delete it.');
    if (row.status === 'DELETED') return { deleted: true };
    if (pending.includes(row.status)) throw new ConflictException('Stop recording and wait for processing to finish before deleting.');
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

  async start(meetingId: string, userId: string) { return this.startForType(meetingId,userId,'MEETING'); }
  async startWebinar(meetingId: string, userId: string) { return this.startForType(meetingId,userId,'WEBINAR'); }
  private async startForType(meetingId: string, userId: string, type: 'MEETING' | 'WEBINAR') {
    requireUuid(meetingId);
    const [meeting] = await this.db.query<{ roomName: string; recordingEnabled: boolean; recordingNoticeAt: Date | null; startedAt: Date | null; endedAt: Date | null }>(
      `SELECT * FROM "Meeting" WHERE id = $1 AND "ownerId" = $2 AND "meetingType"=$3`, [meetingId, userId,type]);
    if (!meeting) throw new NotFoundException('Hosted meeting not found.');
    if (!meeting.recordingEnabled || !meeting.recordingNoticeAt || !meeting.startedAt || meeting.endedAt) throw new ConflictException('Recording requires an active meeting, host permission, and participant notice.');
    const [existing] = await this.db.query<RecordingRow>(`${recordingSelect} WHERE r."meetingId"=$1`, [meetingId]);
    if (existing && !(existing.status === 'FAILED' && existing.errorCode === 'CAPTURE_REJECTED' && !existing.egressId)) return recordingDto(existing,userId);
    if (!this.livekit.configured) throw new ServiceUnavailableException('LiveKit Egress is not configured.');
    recordingOptions(); // Invalid deployment configuration must not create a stuck STARTING row.
    const quota=Number(process.env.RECORDING_STORAGE_QUOTA_BYTES||0);
    if(quota>0 && (await this.storageBytes(userId,true)??0)>=quota) throw new ConflictException('Your recording storage allowance has been reached. Delete recordings before starting another capture.');
    await this.storage.assertPrivate();
    const id = randomUUID();
    const key = `recordings/${meetingId}/${id}.mp4`;
    // One capture per meeting. Concurrent clicks/retries cannot start two jobs.
    const inserted = existing
      ? await this.db.query<{id:string}>(`UPDATE "Recording" SET status='STARTING',"errorCode"=NULL,"updatedAt"=now() WHERE id=$1 AND status='FAILED' AND "errorCode"='CAPTURE_REJECTED' AND "egressId" IS NULL RETURNING id`,[existing.id])
      : await this.db.query<{ id: string }>(`INSERT INTO "Recording" (id,"meetingId","ownerId","objectKey") VALUES ($1,$2,$3,$4) ON CONFLICT ("meetingId") DO NOTHING RETURNING id`, [id, meetingId, userId, key]);
    if (inserted.length) {
      const captureId=inserted[0].id;
      try {
        const info = await this.livekit.start(meeting.roomName, existing?.objectKey || key);
        if (info.egressId && info.roomName === meeting.roomName) await this.db.query(`UPDATE "Recording" SET "egressId"=$2 WHERE id=$1 AND "egressId" IS NULL`,[captureId,info.egressId]);
        await this.applyEgress(info);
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
    const [row] = await this.db.query<RecordingRow>(`${recordingSelect} WHERE r."meetingId" = $1`, [meetingId]);
    return recordingDto(row, userId);
  }
  async stop(id: string, userId: string) { return this.stopForType(id,userId,'MEETING'); }
  async stopWebinar(id: string, userId: string) { return this.stopForType(id,userId,'WEBINAR'); }
  private async stopForType(id: string, userId: string,type:'MEETING'|'WEBINAR') {
    const row = await this.accessible(id, userId,type);
    if (row.ownerId !== userId) throw new ForbiddenException('Only the host can stop recording.');
    if (!pending.includes(row.status) || row.status === 'PROCESSING') return recordingDto(row, userId);
    if (!row.egressId) throw new ConflictException('Recording is still starting. Please retry shortly.');
    try { const info = await this.livekit.stop(row.egressId); await this.applyEgress(info); }
    catch { throw new ServiceUnavailableException('LiveKit could not confirm the stop request. Please retry.'); }
    await this.db.query(`UPDATE "Recording" SET status = 'PROCESSING', "updatedAt" = now() WHERE id = $1 AND status IN ('STARTING','RECORDING')`, [id]);
    const latest=await this.accessible(id,userId,type);
    await this.livekit.updateRoomMetadata(row.roomName, { recording: false, status: latest.status });
    return recordingDto(latest,userId);
  }

  async applyEgress(info: EgressInfo, eventId?: string) {
    if (!info.egressId || !info.roomName) return;
    await this.db.transaction(async client => {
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
      const terminal = [EgressStatus.EGRESS_COMPLETE, EgressStatus.EGRESS_LIMIT_REACHED, EgressStatus.EGRESS_FAILED, EgressStatus.EGRESS_ABORTED].includes(info.status);
      if (terminal) {
        const file = outputFiles(info).find(file => file.filename === row.objectKey);
        if (file && [EgressStatus.EGRESS_COMPLETE, EgressStatus.EGRESS_LIMIT_REACHED].includes(info.status)) {
          const object = await this.storage.inspect(row.objectKey); // Failed HEAD rolls back event, allowing webhook retry.
          if (file.size <= 0n || BigInt(object.bytes) !== file.size || file.duration <= 0n) throw new ServiceUnavailableException('Recording output verification is incomplete. Waiting for a valid duration and matching file size.');
          bytes = object.bytes; version = object.versionId;
          duration = file.duration > 0n ? Number(file.duration) / 1e9 : null;
          status = 'READY';
        } else { status = 'FAILED'; error = 'CAPTURE_FAILED'; }
      }
      if (!terminal && pending.indexOf(status) < pending.indexOf(row.status)) status = row.status;
      await client.query(`UPDATE "Recording" SET "egressId"=$2, status=$3, "sizeBytes"=$4, "durationSeconds"=$5,
        "versionId"=$6, "errorCode"=$7, "partialCapture"=$8, "updatedAt"=now() WHERE id=$1`,
        [row.id, info.egressId, status, bytes, duration, version, error, info.status === EgressStatus.EGRESS_LIMIT_REACHED]);
      await this.livekit.updateRoomMetadata(info.roomName, { recording: status === 'RECORDING', status, egressId: info.egressId });
    });
  }

  async webinarPlayback(id:string, ownerId:string) {
    const row=await this.accessible(id,ownerId,'WEBINAR');
    if(row.status!=='READY' || (row.expiresAt && row.expiresAt.getTime()<=Date.now())) throw new ConflictException('Recording is not ready.');
    return this.storage.signedUrl(row.objectKey,row.versionId,false);
  }
  async roomFinished(roomName: string) {
    // Called only after LiveKit verifies the signed room_finished webhook.
    await this.db.query(`UPDATE "Meeting" SET "endedAt" = COALESCE("endedAt", now()) WHERE "roomName" = $1 AND "meetingType"='MEETING'`, [roomName]);
    await this.reconcile();
  }

  // Backstop for lost webhooks and ambiguous start responses. No credentials,
  // provider payloads or private recording URLs are written to logs.
  async reconcile() {
    if (this.reconciling || !this.db.configured || !this.livekit.configured) return;
    this.reconciling = true;
    try {
      const rows = await this.db.query<RecordingRow>(`${recordingSelect} WHERE r.status IN ('STARTING','RECORDING','PROCESSING') ORDER BY r."updatedAt" LIMIT 25`);
      for (const row of rows) {
        try {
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
