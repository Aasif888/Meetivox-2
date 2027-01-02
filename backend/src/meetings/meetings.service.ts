import { recordingError } from '../recordings/recording-types';
import { BadRequestException, ForbiddenException, HttpException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { randomBytes, randomUUID } from 'node:crypto';
import { RecordingDatabase } from '../recordings/recording-database.service';
import { RecordingsService, requireUuid } from '../recordings/recordings.service';
import { MeetingAuthService, checkPasscode, digest, displayName, hashPasscode } from './meeting-auth.service';
import { MeetingRoomService } from './meeting-room.service';
import { closedState, Meeting, Principal, publicMeeting } from './meeting-types';
import type { PoolClient } from 'pg';

@Injectable()
export class MeetingsService {
  constructor(private readonly db: RecordingDatabase, private readonly auth: MeetingAuthService,
    private readonly rooms: MeetingRoomService, private readonly recordings: RecordingsService) {}

  async rateLimit(key: string, limit = 30) {
    const [row] = await this.db.query<{ count: number }>(`INSERT INTO "MeetingRateLimit" (key,count,"expiresAt") VALUES ($1,1,now()+interval '1 minute')
      ON CONFLICT (key) DO UPDATE SET count=CASE WHEN "MeetingRateLimit"."expiresAt"<now() THEN 1 ELSE "MeetingRateLimit".count+1 END,
      "expiresAt"=CASE WHEN "MeetingRateLimit"."expiresAt"<now() THEN now()+interval '1 minute' ELSE "MeetingRateLimit"."expiresAt" END RETURNING count`, [digest(key)]);
    if (row.count > limit) throw new HttpException('Too many attempts. Please wait a minute and try again.', 429);
    await this.db.query(`DELETE FROM "MeetingRateLimit" WHERE "expiresAt"<now()-interval '10 minutes'`);
  }
  async find(id: string) { requireUuid(id); return this.db.findMeetingById(id); }
  private async authorized(meeting: Meeting, principal: Principal | null, client?: PoolClient) {
    if (!principal || (principal.guest && meeting.accessMode !== 'ANYONE')) return false;
    if (meeting.ownerId === principal.id || meeting.accessMode !== 'INVITE_ONLY') return true;
    const sql = `SELECT "userId" FROM "MeetingParticipant" WHERE "meetingId"=$1 AND "userId"=$2 AND "removedAt" IS NULL`;
    const rows = client ? (await client.query(sql, [meeting.id, principal.id])).rows : await this.db.query(sql, [meeting.id, principal.id]);
    return rows.length > 0;
  }
  private async access(meeting: Meeting, principal: Principal, client: PoolClient) {
    if (!await this.authorized(meeting, principal, client)) return 'ACCESS_DENIED' as const;
    const { rows: member } = await client.query<{ removedAt: Date | null }>(`SELECT "removedAt" FROM "MeetingParticipant" WHERE "meetingId"=$1 AND "userId"=$2`, [meeting.id, principal.id]);
    if (member[0]?.removedAt) return 'ACCESS_DENIED' as const;
    if (meeting.ownerId !== principal.id && meeting.passcodeHash) {
      const { rows } = await client.query(`SELECT 1 FROM "MeetingAccess" WHERE "meetingId"=$1 AND "principalId"=$2 AND "expiresAt">now()`, [meeting.id, principal.id]);
      if (!rows.length) return 'PASSCODE_REQUIRED' as const;
    }
    return null;
  }
  private async hostPresent(meeting: Meeting) {
    if (!meeting.startedAt) return false;
    return (await this.rooms.participants(meeting.roomName)).some(person => person.identity === meeting.ownerId);
  }

  async create(principal: Principal | null, input: Record<string, unknown>) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new BadRequestException('Invalid meeting details.');
    if (!principal || principal.guest) throw new UnauthorizedException('Sign in to create a meeting.');
    await this.rateLimit(`create:${principal.id}`, 10);
    requireUuid(String(input.creationKey ?? ''));
    if (typeof input.title !== 'string' || !input.title.trim() || input.title.trim().length > 120) throw new BadRequestException('Use a meeting title of 1–120 characters.');
    const scheduled = input.scheduledAt ? new Date(String(input.scheduledAt)) : null;
    if (scheduled && (!Number.isFinite(scheduled.getTime()) || scheduled.getTime() <= Date.now() || scheduled.getTime() > Date.now() + 365 * 86400000)) throw new BadRequestException('Choose a future date within the next year.');
    const duration = input.durationMinutes ?? 60;
    if (typeof duration !== 'number' || !Number.isInteger(duration) || duration < 15 || duration > 480) throw new BadRequestException('Choose a duration between 15 minutes and 8 hours.');
    const timezone = typeof input.timezone === 'string' ? input.timezone : 'UTC';
    try { new Intl.DateTimeFormat('en', { timeZone: timezone }); } catch { throw new BadRequestException('Choose a valid timezone.'); }
    for (const key of ['allowGuests', 'waitingRoom', 'joinBeforeHost', 'recordingEnabled', 'allowDownloads']) if (input[key] !== undefined && typeof input[key] !== 'boolean') throw new BadRequestException('Invalid meeting preference.');
    if (input.recapAudience !== undefined && input.recapAudience !== 'HOST' && input.recapAudience !== 'JOINED') throw new BadRequestException('Choose who can access the recap and cloud recordings.');
    const waitingRoom = input.waitingRoom !== false;
    if (waitingRoom && input.joinBeforeHost === true) throw new BadRequestException('Host approval requires the host to be present.');
    if (input.passcode && (typeof input.passcode !== 'string' || input.passcode.length < 4 || input.passcode.length > 64)) throw new BadRequestException('Use a passcode of 4–64 characters.');
    const name = await this.auth.name(principal), id = randomUUID();
    const passcodeHash = input.passcode ? await hashPasscode(input.passcode as string) : null;
    const [meeting] = await this.db.query<Meeting>(`INSERT INTO "Meeting" (id,"ownerId",title,"roomName","hostName","creationKey","scheduledAt",timezone,"durationMinutes","expiresAt","accessMode","waitingRoom","joinBeforeHost","passcodeHash","recordingEnabled","recapAudience","allowDownloads")
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
      ON CONFLICT ("ownerId","creationKey") DO UPDATE SET "creationKey"=EXCLUDED."creationKey" WHERE "Meeting"."meetingType"='MEETING' RETURNING *`,
      [id, principal.id, input.title.trim(), `meetivox-${id}`, name, input.creationKey, scheduled, timezone, duration,
        new Date((scheduled?.getTime() ?? Date.now()) + (scheduled ? duration * 60000 + 2 * 3600000 : 86400000)),
        input.allowGuests ? 'ANYONE' : 'SIGNED_IN', waitingRoom, input.joinBeforeHost === true, passcodeHash,
        input.recordingEnabled === true, input.recapAudience === 'HOST' ? 'HOST' : 'JOINED', input.allowDownloads === true]);
    if (!meeting) throw new NotFoundException('Meeting not found.');
    await this.db.query(`INSERT INTO "MeetingAiRecap" ("meetingId",enabled,automatic,"requestedBy") VALUES($1,true,true,$2) ON CONFLICT DO NOTHING`,[meeting.id,principal.id]);
    return publicMeeting(meeting, { ...principal, name });
  }
  async list(principal: Principal | null, view = 'Upcoming', cursor?: string) {
    if (!principal || principal.guest) throw new UnauthorizedException('Sign in to view meetings.');
    if (!['Upcoming', 'Live', 'Past'].includes(view)) throw new BadRequestException('Invalid meeting filter.');
    if (cursor) requireUuid(cursor);
    const rows = await this.db.query<Meeting>(`SELECT m.* FROM "Meeting" m WHERE m."meetingType"='MEETING' AND (m."ownerId"=$1 OR EXISTS (SELECT 1 FROM "MeetingParticipant" p WHERE p."meetingId"=m.id AND p."userId"=$1 AND p."removedAt" IS NULL))
      AND (CASE WHEN m."endedAt" IS NOT NULL OR m."cancelledAt" IS NOT NULL OR m."expiresAt"<now() THEN 'Past' WHEN m."startedAt" IS NOT NULL THEN 'Live' ELSE 'Upcoming' END)=$2
      AND ($3::uuid IS NULL OR (m."createdAt",m.id)<(SELECT "createdAt",id FROM "Meeting" WHERE id=$3::uuid AND "meetingType"='MEETING'))
      ORDER BY m."createdAt" DESC,m.id DESC LIMIT 21`, [principal.id, view, cursor ?? null]);
    const page = rows.slice(0, 20);
    return { items: page.map(meeting => ({ ...publicMeeting(meeting, principal), status: closedState(meeting) ?? (meeting.startedAt ? 'LIVE' : 'SCHEDULED') })), nextCursor: rows.length > 20 ? page[19].id : null };
  }
  async guest(id: string, input: Record<string, unknown>, existing: Principal | null) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new BadRequestException('Invalid guest details.');
    const meeting = await this.find(id);
    if (existing && !existing.guest) throw new BadRequestException('Use your signed-in account to join.');
    if (!meeting || meeting.accessMode !== 'ANYONE') throw new ForbiddenException('This meeting is unavailable to guests. Sign in with an invited account.');
    if (closedState(meeting) && closedState(meeting) !== 'NOT_OPEN') return { state: closedState(meeting) };
    if (!await checkPasscode(input.passcode, meeting.passcodeHash)) return { state: 'PASSCODE_REQUIRED', message: 'Enter the correct meeting passcode.' };
    const name = displayName(input.name);
    if (existing?.guest) {
      await this.db.query(`UPDATE "MeetingGuest" SET "displayName"=$2 WHERE id=$1`, [existing.id.slice(6), name]);
      return { state: 'READY' };
    }
    const guestId = randomUUID(), secret = randomBytes(32).toString('base64url'), identity = `guest:${guestId}`;
    await this.db.transaction(async client => {
      await client.query(`INSERT INTO "MeetingGuest" (id,"meetingId","tokenHash","displayName","expiresAt") VALUES ($1,$2,$3,$4,now()+interval '8 hours')`, [guestId, id, digest(secret), name]);
      await client.query(`INSERT INTO "MeetingAccess" ("meetingId","principalId","expiresAt") VALUES ($1,$2,now()+interval '8 hours')`, [id, identity]);
    });
    // The Next.js proxy removes this secret from the browser JSON and sets an
    // HttpOnly, SameSite cookie. It is never a LiveKit room token.
    return { state: 'READY', guestSecret: secret };
  }
  async unlock(id: string, principal: Principal | null, passcode: unknown) {
    const meeting = await this.find(id);
    if (!principal || !meeting || !await this.authorized(meeting, principal)) throw new ForbiddenException('Meeting access is unavailable.');
    if (!await checkPasscode(passcode, meeting.passcodeHash)) return { state: 'PASSCODE_REQUIRED', message: 'That passcode is incorrect. Try again.' };
    await this.db.query(`INSERT INTO "MeetingAccess" ("meetingId","principalId","expiresAt") VALUES ($1,$2,now()+interval '8 hours') ON CONFLICT ("meetingId","principalId") DO UPDATE SET "expiresAt"=EXCLUDED."expiresAt"`, [id, principal.id]);
    return { state: 'READY' };
  }
  async status(id: string, principal: Principal | null, heartbeat = false) {
    const meeting = await this.find(id);
    if (!meeting || !await this.authorized(meeting, principal)) {
      if (!principal && meeting?.accessMode === 'ANYONE') return { state: 'IDENTITY_REQUIRED', passcodeRequired: !!meeting.passcodeHash };
      return { state: principal ? 'ACCESS_DENIED' : 'SIGN_IN_REQUIRED' };
    }
    return this.db.transaction(async client => {
      const denied = await this.access(meeting, principal!, client);
      if (denied) return { state: denied };
      const details = publicMeeting(meeting, principal!);
      const closed = closedState(meeting);
      if (closed) return { state: closed, meeting: details };
      if (meeting.locked && principal!.id !== meeting.ownerId) return { state: 'LOCKED', meeting: details };
      if (heartbeat) await client.query(`UPDATE "MeetingAdmission" SET "lastSeenAt"=now() WHERE "meetingId"=$1 AND "principalId"=$2 AND "lastSeenAt">now()-interval '2 minutes' AND status IN ('PENDING','ADMITTED')`, [id, principal!.id]);
      const { rows } = await client.query<{ status: string; lastSeenAt: Date }>(`SELECT status,"lastSeenAt" FROM "MeetingAdmission" WHERE "meetingId"=$1 AND "principalId"=$2`, [id, principal!.id]);
      if (rows[0]?.status === 'REJECTED') return { state: 'REJECTED', meeting: details };
      if (principal!.id !== meeting.ownerId && !meeting.joinBeforeHost && !await this.hostPresent(meeting)) return { state: 'WAITING_FOR_HOST', meeting: details };
      const fresh = rows[0] && rows[0].lastSeenAt.getTime() > Date.now() - 120000;
      if (rows[0]?.status === 'PENDING' && fresh) return { state: 'WAITING_FOR_ADMISSION', meeting: details };
      return { state: 'READY', meeting: details, requiresApproval: principal!.id !== meeting.ownerId && meeting.waitingRoom && !(rows[0]?.status === 'ADMITTED' && fresh) };
    });
  }
  async join(id: string, principal: Principal | null) {
    requireUuid(id);
    await this.find(id);
    if (!principal) return { state: 'SIGN_IN_REQUIRED' };
    await this.rateLimit(`join:${id}:${principal.id}`, 20);
    principal = { ...principal, name: await this.auth.name(principal) };
    return this.db.transaction(async client => {
      const meeting = await this.db.findMeetingById(id,client,true);
      if (!meeting) return { state: 'ACCESS_DENIED' };
      const denied = await this.access(meeting, principal!, client);
      if (denied) return { state: denied };
      const closed = closedState(meeting);
      if (closed) return { state: closed };
      const host = meeting.ownerId === principal!.id;
      if (meeting.locked && !host) return { state: 'LOCKED' };
      if (!host && !meeting.joinBeforeHost && !await this.hostPresent(meeting)) return { state: 'WAITING_FOR_HOST' };
      const { rows: requests } = await client.query<{ status: string; lastSeenAt: Date }>(`SELECT status,"lastSeenAt" FROM "MeetingAdmission" WHERE "meetingId"=$1 AND "principalId"=$2`, [id, principal!.id]);
      const request = requests[0];
      if (request?.status === 'REJECTED') return { state: 'REJECTED' };
      if (!host && meeting.waitingRoom && !(request?.status === 'ADMITTED' && request.lastSeenAt.getTime() > Date.now() - 120000)) {
        await client.query(`INSERT INTO "MeetingAdmission" ("meetingId","principalId","displayName",status) VALUES ($1,$2,$3,'PENDING') ON CONFLICT ("meetingId","principalId") DO UPDATE SET status='PENDING',"lastSeenAt"=now(),"displayName"=EXCLUDED."displayName"`, [id, principal!.id, principal!.name]);
        return { state: 'WAITING_FOR_ADMISSION' }; // No usable token before admission.
      }
      await this.rooms.ensure(meeting);
      const connected = await this.rooms.participants(meeting.roomName);
      const { rows: reservations } = await client.query<{ userId: string }>(`SELECT "userId" FROM "MeetingParticipant" WHERE "meetingId"=$1 AND "reservedUntil">now()`, [id]);
      const occupied = new Set([...connected.filter(person => person.kind !== 2 && !person.permission?.recorder).map(person => person.identity), ...reservations.map(person => person.userId)]);
      occupied.delete(principal!.id);
      if (occupied.size >= meeting.maxParticipants) return { state: 'FULL' };
      const grant = await this.rooms.token(meeting, principal!);
      if (host && !meeting.startedAt) {
        const started = await client.query<{ startedAt: Date }>(`UPDATE "Meeting" SET "startedAt"=COALESCE("startedAt",now()) WHERE id=$1 RETURNING "startedAt"`, [id]);
        meeting.startedAt = started.rows[0].startedAt;
      }
      if (host) await client.query(`INSERT INTO "MeetingAiRecap" ("meetingId",enabled,automatic,"requestedBy") VALUES($1,true,true,$2)
        ON CONFLICT ("meetingId") DO UPDATE SET enabled=true,automatic=true,"requestedBy"=$2,"updatedAt"=now()`,[id,principal!.id]);
      await client.query(`INSERT INTO "MeetingParticipant" ("meetingId","userId","displayName","reservedUntil") VALUES ($1,$2,$3,now()+interval '70 seconds')
        ON CONFLICT ("meetingId","userId") DO UPDATE SET "displayName"=EXCLUDED."displayName","reservedUntil"=EXCLUDED."reservedUntil"`, [id, principal!.id, principal!.name]);
      return { state: 'JOIN', ...grant, meeting: publicMeeting(meeting, principal!) };
    });
  }
  async cancel(id: string, principal: Principal | null) {
    await this.find(id);
    if (!principal) throw new UnauthorizedException();
    await this.db.query(`UPDATE "MeetingAdmission" SET status='CANCELLED' WHERE "meetingId"=$1 AND "principalId"=$2 AND status IN ('PENDING','ADMITTED')`, [id, principal.id]);
    return { cancelled: true };
  }
  private async host(id: string, principal: Principal | null) {
    const meeting = await this.find(id);
    if (!principal || principal.guest || meeting?.ownerId !== principal.id) throw new ForbiddenException('Only the host can use this control.');
    return meeting;
  }
  async waiting(id: string, principal: Principal | null) {
    await this.host(id, principal);
    return { items: await this.db.query<{ principalId: string; displayName: string }>(`SELECT "principalId","displayName" FROM "MeetingAdmission" WHERE "meetingId"=$1 AND status='PENDING' AND "lastSeenAt">now()-interval '2 minutes' ORDER BY "createdAt"`, [id]) };
  }
  async decide(id: string, principal: Principal | null, input: Record<string, unknown>) {
    await this.host(id, principal);
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new BadRequestException('Choose an admission request.');
    if (!['admit', 'reject'].includes(String(input.action)) || (input.principalId !== 'all' && typeof input.principalId !== 'string')) throw new BadRequestException('Choose an admission request.');
    await this.db.transaction(async client => {
      const meeting = await this.db.findMeetingById(id,client,true);
      if (closedState(meeting)) throw new BadRequestException('This meeting is no longer accepting participants.');
      await client.query(`UPDATE "MeetingAdmission" SET status=$3,"lastSeenAt"=now() WHERE "meetingId"=$1 AND ($2='all' OR "principalId"=$2) AND status='PENDING' AND "lastSeenAt">now()-interval '2 minutes'`, [id, input.principalId, input.action === 'admit' ? 'ADMITTED' : 'REJECTED']);
    });
    return { updated: true };
  }
  async end(id: string, principal: Principal | null) {
    const meeting = await this.host(id, principal);
    await this.db.query(`UPDATE "Meeting" SET "endedAt"=COALESCE("endedAt",now()) WHERE id=$1`, [id]);
    await this.recordings.finalizeAudioObservations(id);
    const members = await this.db.query<{ userId: string }>(`SELECT "userId" FROM "MeetingParticipant" WHERE "meetingId"=$1`, [id]);
    const recordings = await this.db.query<{ id: string }>(`SELECT id FROM "Recording" WHERE "meetingId"=$1 AND status IN ('STARTING','RECORDING','PROCESSING')`, [id]);
    for (const row of recordings) { try { await this.recordings.finish(row.id, principal!.id); } catch { /* Reconciliation retries finalization. */ } }
    await this.rooms.end(meeting.roomName, members.map(member => member.userId));
    await this.db.query(`UPDATE "Meeting" SET "roomClosedAt"=now() WHERE id=$1`, [id]);
    return { state: 'ENDED' };
  }
  async recordNotice(id: string, principal: Principal | null, enable = false) {
    const meeting = await this.host(id, principal);
    if (closedState(meeting) || !meeting.startedAt || (!meeting.recordingEnabled && !enable)) throw new BadRequestException('Recording is not enabled for this active meeting.');
    await this.rooms.setMetadata(meeting.roomName, { recordingNoticeAt: new Date().toISOString(), recordingEnabled: true });
    await this.db.query(`UPDATE "Meeting" SET "recordingEnabled"=true,"recordingNoticeAt"=COALESCE("recordingNoticeAt",now()) WHERE id=$1 AND "endedAt" IS NULL`, [id]);
    return { recordingNoticeAt: new Date().toISOString() };
  }
  async recording(id: string, principal: Principal | null) {
    await this.host(id, principal);
    const [row] = await this.db.query<{ id: string; status: string; errorCode: string|null; egressId:string|null }>(`SELECT id,status,"errorCode","egressId" FROM "Recording" WHERE "meetingId"=$1 AND "captureKind"='VIDEO' ORDER BY "createdAt" DESC LIMIT 1`, [id]);
    return { recording: row ? {id:row.id,status:row.status,error:recordingError(row.errorCode),canStop:!!row.egressId && ['STARTING','RECORDING'].includes(row.status),canRetry:row.status==='FAILED'&&row.errorCode==='CAPTURE_REJECTED'&&!row.egressId} : null };
  }
  async connected(id: string, principal: Principal | null) {
    const meeting = await this.host(id,principal);
    if (closedState(meeting)) throw new BadRequestException('This meeting is no longer active.');
    // ensureAudio verifies the host's LiveKit presence before creating a capture.
    const audio = await this.recordings.ensureAudio(id,principal!.id);
    return { status: audio.status, error: audio.error };
  }
  async microphoneActivity(id: string, principal: Principal | null) {
    if (!principal) throw new ForbiddenException('Join the meeting before reporting microphone activity.');
    const meeting = await this.db.findMeetingById(id);
    if (!meeting || closedState(meeting)) throw new BadRequestException('This meeting is no longer active.');
    const [member] = await this.db.query<{ removedAt: Date | null }>(`SELECT "removedAt" FROM "MeetingParticipant" WHERE "meetingId"=$1 AND "userId"=$2`, [id,principal.id]);
    if (!member || member.removedAt || !await this.rooms.participant(meeting.roomName, principal.id)) throw new ForbiddenException('A connected participant is required.');
    // Positive observations only. They can prevent a silence result, never prove one.
    await this.recordings.microphoneObserved(meeting.roomName, [principal.id]);
    await this.recordings.ensureAudio(id, meeting.ownerId);
    return { received: true };
  }
  async participantEvent(roomName: string, identity: string, sid: string, joined: boolean) {
    const meeting = await this.db.findMeetingByRoomName(roomName);
    if (!meeting) return;
    const [member] = await this.db.query<{ removedAt: Date | null; reservedUntil: Date | null; joinedAt: Date | null }>(`SELECT * FROM "MeetingParticipant" WHERE "meetingId"=$1 AND "userId"=$2`, [meeting.id, identity]);
    if (joined && (!member || member.removedAt || closedState(meeting) || (!member.joinedAt && (!member.reservedUntil || member.reservedUntil.getTime() < Date.now())))) {
      await this.rooms.remove(roomName, identity); return;
    }
    if (joined) await this.db.query(`UPDATE "MeetingParticipant" SET "joinedAt"=COALESCE("joinedAt",now()),"leftAt"=NULL,"participantSid"=$3,"reservedUntil"=NULL WHERE "meetingId"=$1 AND "userId"=$2`, [meeting.id, identity, sid]);
    else await this.db.query(`UPDATE "MeetingParticipant" SET "leftAt"=now(),"reservedUntil"=NULL WHERE "meetingId"=$1 AND "userId"=$2 AND "participantSid"=$3`, [meeting.id, identity, sid]);
    if (joined && identity === meeting.ownerId) {
      try { await this.recordings.ensureAudio(meeting.id,meeting.ownerId); } catch { /* Connected heartbeat and worker retry safely. */ }
    }
  }
}
