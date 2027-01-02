import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, ServiceUnavailableException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { backgroundTimer } from '../common/background-timer';
import type { PoolClient } from 'pg';
import type { WebhookEvent } from 'livekit-server-sdk';
import { RecordingDatabase } from '../recordings/recording-database.service';
import { RecordingsService, requireUuid } from '../recordings/recordings.service';
import { WebinarEmailService } from './webinar-email.service';
import { WebinarRoomService } from './webinar-room.service';
import { Webinar, Registration, accessConfigured, enabled, fields, hashed, newActivity, publicDetails, registrationReply, slug, statusSql, text, tokenRegistration, validateDetails, verifyAccess, csvCell } from './webinar-core';
const select = `SELECT w.*,${statusSql} AS status FROM "Webinar" w`;
@Injectable()
export class WebinarsService implements OnModuleInit, OnModuleDestroy {
    private timer?: ReturnType<typeof setInterval>;
    private busy = false;
    private logger = new Logger(WebinarsService.name);
    constructor(private readonly db: RecordingDatabase, private readonly email: WebinarEmailService, private readonly rooms: WebinarRoomService, private readonly recordings: RecordingsService) { }
    private metric(event: string, w?: string, r?: string, outcome = 'ok') { this.logger.log(JSON.stringify({ event: 'webinar.' + event, webinarId: w, registrationId: r, outcome })); }
    async owner(id: string, owner: string) { requireUuid(id); const [w] = await this.db.query<Webinar>(`${select} WHERE w.id=$1 AND w."ownerId"=$2`, [id, owner]); if (!w)
        throw new NotFoundException('Webinar not found.'); return w; }
    private async bySlug(value: string) { if (!/^webinar-[a-z0-9]{8}$/.test(value))
        throw new NotFoundException('Webinar not found.'); const [w] = await this.db.query<Webinar>(`${select} WHERE w.slug=$1`, [value]); if (!w)
        throw new NotFoundException('Webinar not found.'); return w; }
    private async room(w: Webinar) { const m = await this.db.findWebinarMeetingById(w.meetingId); if (!m)
        throw new NotFoundException('Webinar not found.'); return m.roomName; }
    async rate(key: string, limit: number, seconds = 600) { const [r] = await this.db.query<{
        count: number;
    }>(`INSERT INTO "MeetingRateLimit" (key,count,"expiresAt") VALUES($1,1,now()+$2*interval '1 second') ON CONFLICT(key) DO UPDATE SET count=CASE WHEN "MeetingRateLimit"."expiresAt"<now() THEN 1 ELSE "MeetingRateLimit".count+1 END,"expiresAt"=CASE WHEN "MeetingRateLimit"."expiresAt"<now() THEN EXCLUDED."expiresAt" ELSE "MeetingRateLimit"."expiresAt" END RETURNING count`, ['webinar:' + hashed(key), seconds]); return r.count <= limit; }
    async create(owner: string, input: unknown) {
        newActivity();
        const v = validateDetails(input), key = String((input as Record<string, unknown>).creationKey ?? '');
        requireUuid(key);
        if (!await this.rate('create:' + owner, 20))
            throw new ConflictException('Please wait before creating another webinar.');
        const result = await this.db.transaction(async (c) => {
            const id = randomUUID(), meetingId = randomUUID();
            const { rows: ms } = await c.query<{
                id: string;
                meetingType: string;
            }>(`INSERT INTO "Meeting" (id,"ownerId",title,"roomName","creationKey","meetingType","recordingEnabled","recapAudience","accessMode") VALUES($1,$2,$3,$4,$5,'WEBINAR',$6,'HOST','INVITE_ONLY') ON CONFLICT("ownerId","creationKey") DO UPDATE SET "creationKey"=EXCLUDED."creationKey" RETURNING id,"meetingType"`, [meetingId, owner, v.title, `webinar-${meetingId}`, key, v.recordingEnabled]);
            if (ms[0].meetingType !== 'WEBINAR')
                throw new ConflictException('Use a new request identifier.');
            const { rows } = await c.query<Webinar>(`INSERT INTO "Webinar" (id,"ownerId","meetingId","creationKey",slug,title,description,"hostName","scheduledAt",timezone,"durationMinutes","maxAttendees","recordingEnabled",speakers) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb) ON CONFLICT("ownerId","creationKey") DO UPDATE SET "creationKey"=EXCLUDED."creationKey" RETURNING *`, [id, owner, ms[0].id, key, slug(), v.title, v.description ?? null, v.hostName ?? null, v.scheduledAt, v.timezone, v.durationMinutes, v.maxAttendees, v.recordingEnabled, JSON.stringify(v.speakers ?? [])]);
            return rows[0];
        });
        this.metric('created', result.id);
        return this.owner(result.id, owner);
    }
    async list(owner: string, view = 'upcoming', cursor?: string) {
        if (!['upcoming', 'live', 'past'].includes(view))
            throw new BadRequestException('Invalid webinar view.');
        if (cursor)
            requireUuid(cursor);
        const states = view === 'live' ? ['LIVE'] : view === 'past' ? ['ENDED', 'CANCELLED', 'MISSED'] : ['SCHEDULED'];
        const rows = await this.db.query<Webinar>(`${select} WHERE w."ownerId"=$1 AND (${statusSql})=ANY($2::text[]) AND ($3::uuid IS NULL OR (w."scheduledAt",w.id)<(SELECT "scheduledAt",id FROM "Webinar" WHERE id=$3 AND "ownerId"=$1)) ORDER BY w."scheduledAt" DESC,w.id DESC LIMIT 21`, [owner, states, cursor ?? null]);
        return { items: rows.slice(0, 20), nextCursor: rows.length > 20 ? rows[19].id : null, enabled: enabled(), emailAvailable: await this.email.available() };
    }
    async update(id: string, owner: string, input: unknown) {
        await this.owner(id, owner);
        const v = validateDetails(input, true);
        delete v.creationKey;
        return this.db.transaction(async (c) => {
            const w = (await c.query<Webinar>(`SELECT * FROM "Webinar" WHERE id=$1 AND "ownerId"=$2 FOR UPDATE`, [id, owner])).rows[0];
            if (w.endedAt || w.cancelledAt || w.endingAt)
                throw new ConflictException('This webinar can no longer be edited.');
            if (w.startedAt && Object.keys(v).some(k => !['title', 'description', 'hostName', 'speakers'].includes(k)))
                throw new ConflictException('Only event descriptions can change after starting.');
            const values: unknown[] = [id], sets = Object.entries(v).map(([key, value], i) => { values.push(key === 'speakers' ? JSON.stringify(value) : value); return `"${key}"=$${i + 2}${key === 'speakers' ? '::jsonb' : ''}`; });
            if (sets.length)
                await c.query(`UPDATE "Webinar" SET ${sets.join(',')},"updatedAt"=now() WHERE id=$1`, values);
            if (v.title !== undefined || v.recordingEnabled !== undefined)
                await c.query(`UPDATE "Meeting" SET title=COALESCE($2,title),"recordingEnabled"=COALESCE($3,"recordingEnabled") WHERE id=$1 AND "meetingType"='WEBINAR'`, [w.meetingId, v.title ?? null, v.recordingEnabled ?? null]);
            if (v.scheduledAt && new Date(v.scheduledAt as Date).getTime() !== w.scheduledAt.getTime()) {
                const { rows } = await c.query<{
                    id: string;
                }>(`SELECT id FROM "WebinarRegistration" WHERE "webinarId"=$1 AND status<>'CANCELLED' AND "emailBouncedAt" IS NULL`, [id]);
                for (const r of rows)
                    await this.email.queue(c, r.id, 'RESCHEDULED');
            }
            return { updated: true };
        });
    }
    async detail(value: string) { const w = await this.bySlug(value); return { ...publicDetails(w), registrationAvailable: enabled() && !w.endedAt && !w.cancelledAt && await this.email.available() }; }
    async status(value: string) { const w = await this.bySlug(value); const [r] = await this.db.query<{
        status: string;
    }>(`SELECT status FROM "Recording" WHERE "meetingId"=$1`, [w.meetingId]); return { ...publicDetails(w), recordingStatus: r?.status ?? null }; }
    async register(value: string, input: unknown, ip: string) {
        const v = fields(input, ['email', 'displayName', 'website']), email = text(v.email, 254, true)!, name = text(v.displayName, 120, true)!;
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
            throw new BadRequestException('Enter a valid email address.');
        const normalized = email.toLowerCase();
        if (v.website || !await this.rate('ip:' + ip, 50) || !await this.rate('email:' + normalized, 5))
            return registrationReply;
        const w = await this.bySlug(value);
        newActivity();
        if (!await this.email.available())
            throw new ServiceUnavailableException('Email registration is temporarily unavailable. Please try later.');
        if (w.cancelledAt || w.endedAt)
            return registrationReply;
        await this.db.transaction(async (c) => {
            const current = (await c.query<Webinar>(`SELECT * FROM "Webinar" WHERE id=$1 FOR UPDATE`, [w.id])).rows[0];
            if (current.cancelledAt || current.endedAt)
                return;
            const { rows } = await c.query<Registration>(`INSERT INTO "WebinarRegistration" (id,"webinarId",email,"emailNormalized","displayName") VALUES($1,$2,$3,$4,$5) ON CONFLICT("webinarId","emailNormalized") DO UPDATE SET "emailNormalized"=EXCLUDED."emailNormalized" RETURNING *`, [randomUUID(), w.id, email, normalized, name]);
            const r = rows[0];
            if (r.status === 'CANCELLED' || r.emailBouncedAt)
                return;
            await this.email.queue(c, r.id);
        });
        this.metric('registration_queued', w.id);
        return registrationReply;
    }
    async start(id: string, owner: string) {
        let w = await this.owner(id, owner);
        if (!w.startedAt)
            newActivity();
        if (!accessConfigured())
            throw new ServiceUnavailableException('Webinar access keys are not configured.');
        if (w.cancelledAt || w.endedAt || w.endingAt)
            throw new ConflictException('This webinar has ended or been cancelled.');
        if (Date.now() < w.scheduledAt.getTime() - 1800000)
            throw new ConflictException('You can start setup 30 minutes before the scheduled time.');
        const name = await this.room(w);
        await this.rooms.ensure(w, name);
        try {
            w = await this.db.transaction(async (c) => { const { rows } = await c.query<Webinar>(`SELECT * FROM "Webinar" WHERE id=$1 FOR UPDATE`, [id]); if (rows[0].endedAt || rows[0].cancelledAt || rows[0].endingAt)
                throw new ConflictException('Webinar is closing.'); await c.query(`UPDATE "Webinar" SET "startedAt"=COALESCE("startedAt",now()),"roomEmptySince"=NULL,"hostAbsentSince"=NULL WHERE id=$1`, [id]); await c.query(`UPDATE "Meeting" SET "startedAt"=COALESCE("startedAt",now()),"recordingNoticeAt"=now() WHERE id=$1 AND "meetingType"='WEBINAR'`, [w.meetingId]); return rows[0]; });
        }
        catch (e) {
            await this.rooms.close(name, []);
            throw e;
        }
        await this.rooms.metadata(name, { recordingNotice: true, recordingEnabled: w.recordingEnabled, hostAbsent: false });
        this.metric('started', id);
        return { ...await this.rooms.token(name, 'host:' + owner, true, w.hostName), webinar: publicDetails({ ...w, status: 'LIVE' }) };
    }
    async join(value: string, input: unknown) {
        const v = fields(input, ['token']), token = String(v.token || ''), regId = tokenRegistration(token);
        if (!await this.rate('join:' + hashed(token), 30, 60))
            throw new ConflictException('Please wait a moment before reconnecting.');
        const w = await this.bySlug(value);
        const [registration] = await this.db.query<Registration>(`SELECT * FROM "WebinarRegistration" WHERE id=$1 AND "webinarId"=$2`, [regId, w.id]);
        if (!registration)
            throw new NotFoundException('This access link is unavailable.');
        verifyAccess(token, w, registration);
        if (w.endedAt || w.endingAt)
            throw new ConflictException('This webinar has ended.');
        if (w.status !== 'LIVE' || Date.now() < w.scheduledAt.getTime())
            throw new ConflictException('The webinar is not open yet.');
        const name = await this.room(w);
        if (!await this.rooms.exists(name))
            throw new ConflictException('Waiting for the host to reconnect.');
        await this.db.transaction(async (c) => {
            const current = (await c.query<Webinar>(`SELECT * FROM "Webinar" WHERE id=$1 FOR UPDATE`, [w.id])).rows[0], r = (await c.query<Registration>(`SELECT * FROM "WebinarRegistration" WHERE id=$1 FOR UPDATE`, [regId])).rows[0];
            verifyAccess(token, current, r);
            if (!current.startedAt || current.endedAt || current.endingAt || Date.now() < current.scheduledAt.getTime())
                throw new ConflictException('The webinar is not open.');
            const existing = (await c.query(`SELECT id FROM "WebinarPresence" WHERE "registrationId"=$1`, [regId])).rows;
            if (!existing.length)
                newActivity();
            const { rows: count } = await c.query<{
                used: number;
            }>(`SELECT count(*)::int AS used FROM "WebinarPresence" WHERE "webinarId"=$1 AND "registrationId"<>$2 AND (state='ACTIVE' OR (state='RESERVED' AND "reservedUntil">now()))`, [w.id, regId]);
            if (count[0].used >= current.maxAttendees)
                throw new ConflictException('This webinar is full. Try again when a place becomes available.');
            await c.query(`INSERT INTO "WebinarPresence" (id,"webinarId","registrationId",state,"reservedUntil","lastSeenAt") VALUES($1,$2,$3,'RESERVED',now()+interval '5 minutes',now()) ON CONFLICT("registrationId") DO UPDATE SET state=CASE WHEN "WebinarPresence".state='ACTIVE' THEN 'ACTIVE'::"PresenceState" ELSE 'RESERVED'::"PresenceState" END,"reservedUntil"=EXCLUDED."reservedUntil","lastSeenAt"=now()`, [randomUUID(), w.id, regId]);
            await c.query(`UPDATE "WebinarRegistration" SET "emailVerifiedAt"=COALESCE("emailVerifiedAt",now()),"lastJoinedAt"=now() WHERE id=$1`, [regId]);
        });
        this.metric('join', w.id, regId);
        return { ...await this.rooms.token(name, 'attendee:' + regId, false), webinar: publicDetails(w) };
    }
    async recording(id: string, owner: string, action?: string) {
        const w = await this.owner(id, owner);
        const [r] = await this.db.query<{
            id: string;
            status: string;
        }>(`SELECT id,status FROM "Recording" WHERE "meetingId"=$1`, [w.meetingId]);
        if (!action)
            return { recording: r ?? null };
        if (action === 'stop') {
            if (!r)
                return { recording: null };
            return this.recordings.stopWebinar(r.id, owner);
        }
        if (!w.startedAt || w.endedAt || w.endingAt || !w.recordingEnabled)
            throw new ConflictException('Recording is not enabled for this live webinar.');
        const name = await this.room(w);
        await this.rooms.metadata(name, { recordingNotice: true, recordingEnabled: true });
        await this.db.query(`UPDATE "Meeting" SET "recordingNoticeAt"=now() WHERE id=$1 AND "meetingType"='WEBINAR'`, [w.meetingId]);
        if (action === 'notice')
            return { notified: true };
        const result = await this.recordings.startWebinar(w.meetingId, owner);
        await this.db.query(`UPDATE "Webinar" SET "recordingStartedAt"=COALESCE("recordingStartedAt",now()) WHERE id=$1`, [id]);
        return result;
    }
    async end(id: string, owner: string) { const w = await this.owner(id, owner); if (w.endedAt)
        return { ended: true }; await this.db.query(`UPDATE "Webinar" SET "endingAt"=COALESCE("endingAt",now()) WHERE id=$1`, [id]);
        // A pending start or an uncertain stop must not trap everyone in the room.
        // Closing the room disconnects the recorder; reconciliation checks its final output.
        try { await this.recording(id, owner, 'stop'); }
        catch { this.metric('recording_stop_pending', id, undefined, 'reconcile'); }
        const rows = await this.db.query<{
        id: string;
    }>(`SELECT id FROM "WebinarRegistration" WHERE "webinarId"=$1`, [id]); await this.rooms.close(await this.room(w), ['host:' + owner, ...rows.map(r => 'attendee:' + r.id)]); await this.db.transaction(async (c) => { await c.query(`UPDATE "Webinar" SET "endedAt"=COALESCE("endedAt",now()) WHERE id=$1`, [id]); await c.query(`UPDATE "Meeting" SET "endedAt"=COALESCE("endedAt",now()),"roomClosedAt"=now() WHERE id=$1 AND "meetingType"='WEBINAR'`, [w.meetingId]); await c.query(`UPDATE "WebinarPresence" SET state='LEFT',"participantSid"=NULL,"leftAt"=now() WHERE "webinarId"=$1`, [id]); }); this.metric('ended', id); return { ended: true }; }
    async cancel(id: string, owner: string) { await this.owner(id, owner); await this.db.transaction(async (c) => { const w = (await c.query<Webinar>(`SELECT * FROM "Webinar" WHERE id=$1 FOR UPDATE`, [id])).rows[0]; if (w.cancelledAt)
        return; if (w.startedAt || w.endedAt)
        throw new ConflictException('Only webinars that have not started can be cancelled.'); await c.query(`UPDATE "Webinar" SET "cancelledAt"=now() WHERE id=$1`, [id]); await c.query(`UPDATE "Meeting" SET "cancelledAt"=now() WHERE id=$1 AND "meetingType"='WEBINAR'`, [w.meetingId]); const { rows } = await c.query<{
        id: string;
    }>(`SELECT id FROM "WebinarRegistration" WHERE "webinarId"=$1 AND status<>'CANCELLED'`, [id]); for (const r of rows)
        await this.email.queue(c, r.id, 'CANCELLED'); }); return { cancelled: true }; }
    async registrations(id: string, owner: string, cursor?: string) { await this.owner(id, owner); if (cursor)
        requireUuid(cursor); const rows = await this.db.query<Registration>(`SELECT id,email,"displayName",status,"createdAt","firstJoinedAt","lastJoinedAt","emailBouncedAt" FROM "WebinarRegistration" WHERE "webinarId"=$1 AND ($2::uuid IS NULL OR id>$2) ORDER BY id LIMIT 51`, [id, cursor ?? null]); return { items: rows.slice(0, 50), nextCursor: rows.length > 50 ? rows[49].id : null }; }
    async export(id: string, owner: string) { await this.owner(id, owner); const rows = await this.db.query<Record<string, unknown>>(`SELECT email,"displayName",status,"createdAt","firstJoinedAt" FROM "WebinarRegistration" WHERE "webinarId"=$1 ORDER BY "createdAt" LIMIT 10001`, [id]); if (rows.length > 10000)
        throw new ConflictException('Export is too large. Export through your administrator.'); return { csv: ['Email,Name,Status,Registered,First joined', ...rows.map(r => [r.email, r.displayName, r.status, r.createdAt, r.firstJoinedAt].map(csvCell).join(','))].join('\r\n') }; }
    async attendanceExport(id: string, owner: string) {
        await this.owner(id, owner);
        const rows = await this.db.query<Record<string, unknown>>(`SELECT email,"displayName",status,"createdAt","firstJoinedAt","lastJoinedAt" FROM "WebinarRegistration" WHERE "webinarId"=$1 ORDER BY "createdAt",id LIMIT 10001`, [id]);
        if (rows.length > 10000) throw new ConflictException('Export is too large. Export through your administrator.');
        const utc = (value: unknown) => value ? new Date(value as string | Date).toISOString() : '';
        return {csv: ['Email,Name,Registration status,Attendance,Registered (UTC),First joined (UTC),Latest joined (UTC)',
            ...rows.map(r => [r.email,r.displayName,r.status,r.firstJoinedAt?'Attended':'Not attended',utc(r.createdAt),utc(r.firstJoinedAt),utc(r.lastJoinedAt)].map(csvCell).join(','))].join('\r\n')};
    }
    async remove(id: string, owner: string, registrationId: string, erase = false) {
        const w = await this.owner(id, owner);
        requireUuid(registrationId);
        await this.db.transaction(async (c) => { await c.query(`SELECT id FROM "Webinar" WHERE id=$1 FOR UPDATE`, [id]); const result = await c.query(`UPDATE "WebinarRegistration" SET status='CANCELLED',"tokenVersion"="tokenVersion"+CASE WHEN status='CANCELLED' THEN 0 ELSE 1 END WHERE id=$1 AND "webinarId"=$2 RETURNING id`, [registrationId, id]); if (!result.rows.length)
            throw new NotFoundException('Registration not found.'); await c.query(`UPDATE "WebinarPresence" SET state='LEFT',"leftAt"=now(),"participantSid"=NULL,"eventAt"=now() WHERE "registrationId"=$1`, [registrationId]); await c.query(`UPDATE "WebinarEmailOutbox" SET status='SUPPRESSED' WHERE "registrationId"=$1 AND status='QUEUED'`, [registrationId]); });
        await this.rooms.remove(await this.room(w), 'attendee:' + registrationId);
        if (erase)
            await this.db.transaction(async (c) => { await c.query(`DELETE FROM "WebinarEmailOutbox" WHERE "registrationId"=$1`, [registrationId]); await c.query(`UPDATE "WebinarRegistration" SET email='',"emailNormalized"='anon:'||id::text,"displayName"='',"anonymizedAt"=now() WHERE id=$1 AND "webinarId"=$2`, [registrationId, id]); });
        this.metric(erase ? 'registration_deleted' : 'removed', id, registrationId);
        return { removed: true };
    }
    async presence(id: string, owner: string) { await this.owner(id, owner); const items = await this.db.query(`SELECT p."registrationId",p.state,p."activeAt",r."displayName",r.email FROM "WebinarPresence" p JOIN "WebinarRegistration" r ON r.id=p."registrationId" WHERE p."webinarId"=$1 AND (p.state='ACTIVE' OR (p.state='RESERVED' AND p."reservedUntil">now())) ORDER BY p."activeAt" LIMIT 100`, [id]); return { items, count: items.filter((r: any) => r.state === 'ACTIVE').length }; }
    async publish(id: string, owner: string, publish: boolean) { const w = await this.owner(id, owner); let recordingId = null; if (publish) {
        if (!w.endedAt)
            throw new ConflictException('End the webinar before publishing its replay.');
        const [r] = await this.db.query<{
            id: string;
        }>(`SELECT id FROM "Recording" WHERE "meetingId"=$1 AND status='READY' AND ("expiresAt" IS NULL OR "expiresAt">now())`, [w.meetingId]);
        if (!r)
            throw new ConflictException('A completed recording is required.');
        recordingId = r.id;
    } await this.db.query(`UPDATE "Webinar" SET "recapPublished"=$2,"recapRecordingId"=$3,"recapPublishedAt"=CASE WHEN $2 THEN now() ELSE NULL END WHERE id=$1`, [id, publish, recordingId]); return { published: publish }; }
    async recap(value: string) { const w = await this.bySlug(value); if (!w.recapPublished || !w.recapRecordingId)
        throw new NotFoundException('No replay is available.'); return this.recordings.webinarPlayback(w.recapRecordingId, w.ownerId); }
    private async markActive(c: PoolClient, w: Webinar, registrationId: string, sid: string, at: Date) {
        const updated = await c.query(`UPDATE "WebinarPresence" SET state='ACTIVE',"participantSid"=$2,"eventAt"=$3,"activeAt"=COALESCE("activeAt",$3),"lastSeenAt"=$3,"leftAt"=NULL WHERE "registrationId"=$1 AND ("eventAt" IS NULL OR "eventAt"<$3 OR ("eventAt"=$3 AND "participantSid"=$2)) RETURNING id`, [registrationId, sid, at]);
        if (!updated.rows.length)
            return;
        const first = await c.query(`UPDATE "WebinarRegistration" SET "firstJoinedAt"=COALESCE("firstJoinedAt",$2),"lastJoinedAt"=$2 WHERE id=$1 AND "firstJoinedAt" IS NULL RETURNING id`, [registrationId, at]);
        await c.query(`UPDATE "Webinar" SET "attendedCount"="attendedCount"+$2,"peakAttendees"=GREATEST("peakAttendees",(SELECT count(*)::int FROM "WebinarPresence" WHERE "webinarId"=$1 AND state='ACTIVE')) WHERE id=$1`, [w.id, first.rows.length]);
    }
    async webhook(meetingId: string, event: WebhookEvent) {
        if (!event.id)
            throw new BadRequestException('Webhook event identifier is required.');
        await this.db.transaction(async (c) => {
            const claimed = await c.query(`INSERT INTO "WebinarWebhookEvent" ("eventId") VALUES($1) ON CONFLICT DO NOTHING RETURNING "eventId"`, [event.id]);
            if (!claimed.rows.length) {
                this.metric('duplicate_webhook');
                return;
            }
            const w = (await c.query<Webinar>(`SELECT * FROM "Webinar" WHERE "meetingId"=$1 FOR UPDATE`, [meetingId])).rows[0];
            if (!w)
                return;
            const at = new Date(Number(event.createdAt) * 1000);
            if (!Number.isFinite(at.getTime()))
                throw new BadRequestException('Invalid event time.');
            if (event.event === 'room_finished' && !w.endedAt && !w.cancelledAt) {
                if (Date.now() < w.scheduledAt.getTime()) {
                    await c.query(`UPDATE "Webinar" SET "startedAt"=NULL,"roomEmptySince"=NULL WHERE id=$1`, [w.id]);
                    await c.query(`UPDATE "Meeting" SET "startedAt"=NULL WHERE id=$1 AND "meetingType"='WEBINAR'`, [meetingId]);
                }
                else
                    await c.query(`UPDATE "Webinar" SET "roomEmptySince"=COALESCE("roomEmptySince",now()) WHERE id=$1`, [w.id]);
                return;
            }
            const p = event.participant;
            if (!p?.identity.startsWith('attendee:') || !['participant_joined', 'participant_left'].includes(event.event))
                return;
            const id = p.identity.slice(9);
            if (!/^[0-9a-f-]{36}$/.test(id))
                return;
            const r = (await c.query<Registration>(`SELECT * FROM "WebinarRegistration" WHERE id=$1 AND "webinarId"=$2`, [id, w.id])).rows[0];
            if (!r || r.status !== 'REGISTERED' || r.emailBouncedAt || w.endedAt || w.cancelledAt)
                return;
            if (event.event === 'participant_joined')
                await this.markActive(c, w, id, p.sid, at);
            else
                await c.query(`UPDATE "WebinarPresence" SET state='LEFT',"leftAt"=$3,"eventAt"=$3 WHERE "registrationId"=$1 AND "participantSid"=$2 AND ("eventAt" IS NULL OR "eventAt"<=$3)`, [id, p.sid, at]);
        });
    }
    async reconcile(w: Webinar) {
        const name = await this.room(w), at = new Date(), participants = (await this.rooms.participants(name)).filter(p => p.kind !== 2 && !p.permission?.recorder);
        const ids: string[] = [];
        const allowed = await this.db.query<{
            id: string;
            status: string;
            emailBouncedAt: Date | null;
            presenceId: string;
        }>(`SELECT r.id,r.status,r."emailBouncedAt",p.id AS "presenceId" FROM "WebinarRegistration" r LEFT JOIN "WebinarPresence" p ON p."registrationId"=r.id WHERE r."webinarId"=$1`, [w.id]);
        for (const p of participants) {
            if (p.identity === 'host:' + w.ownerId)
                continue;
            const r = allowed.find(r => 'attendee:' + r.id === p.identity);
            if (!r || !r.presenceId || r.status !== 'REGISTERED' || r.emailBouncedAt) {
                await this.rooms.remove(name, p.identity);
                continue;
            }
            ids.push(r.id);
        }
        await this.db.transaction(async (c) => {
            const current = (await c.query<Webinar>(`SELECT * FROM "Webinar" WHERE id=$1 FOR UPDATE`, [w.id])).rows[0];
            if (current.endedAt || current.cancelledAt)
                return;
            const missing = await c.query(`UPDATE "WebinarPresence" SET state='LEFT',"leftAt"=$3,"eventAt"=$3 WHERE "webinarId"=$1 AND state='ACTIVE' AND NOT("registrationId"=ANY($2::uuid[])) AND ("eventAt" IS NULL OR "eventAt"<=$3) RETURNING id`, [w.id, ids, at]);
            if (missing.rows.length)
                this.metric('presence_drift', w.id, undefined, 'repaired');
            for (const id of ids) {
                const p = participants.find(p => p.identity === 'attendee:' + id)!;
                await this.markActive(c, current, id, p.sid, at);
            }
            const host = participants.some(p => p.identity === 'host:' + w.ownerId);
            await c.query(`UPDATE "Webinar" SET "roomEmptySince"=CASE WHEN $2 THEN NULL ELSE COALESCE("roomEmptySince",$4) END,"hostAbsentSince"=CASE WHEN $3 THEN NULL ELSE COALESCE("hostAbsentSince",$4) END WHERE id=$1`, [w.id, host || ids.length > 0, host, at]);
        });
        return this.owner(w.id, w.ownerId);
    }
    async tick() {
        if (this.busy || !this.db.configured)
            return;
        this.busy = true;
        try {
            const live = await this.db.query<Webinar>(`${select} WHERE (${statusSql})='LIVE' ORDER BY w."startedAt" LIMIT 100`);
            for (const original of live)
                try {
                    let w = await this.reconcile(original);
                    if (!w)
                        continue;
                    const now = Date.now(), before = now < w.scheduledAt.getTime(), empty = w.roomEmptySince && now - w.roomEmptySince.getTime() >= 900000, absent = w.hostAbsentSince ? now - w.hostAbsentSince.getTime() : 0;
                    if (w.endingAt || now - w.startedAt!.getTime() >= 43200000 || (!before && (empty || absent >= 1800000))) {
                        await this.end(w.id, w.ownerId);
                        this.metric('cleanup_ended', w.id);
                        continue;
                    }
                    if (before && empty) {
                        await this.rooms.close(await this.room(w), []);
                        await this.db.transaction(async (c) => { await c.query(`UPDATE "Webinar" SET "startedAt"=NULL,"roomEmptySince"=NULL WHERE id=$1 AND "endedAt" IS NULL`, [w!.id]); await c.query(`UPDATE "Meeting" SET "startedAt"=NULL WHERE id=$1 AND "meetingType"='WEBINAR'`, [w!.meetingId]); });
                        continue;
                    }
                    await this.rooms.metadata(await this.room(w), { hostAbsent: absent >= 600000, recordingEnabled: w.recordingEnabled, recordingNotice: true });
                    if (!before && w.recordingEnabled && !w.recordingStartedAt && !w.endingAt)
                        await this.recording(w.id, w.ownerId, 'start');
                }
                catch {
                    this.metric('reconciliation_failed', original.id, undefined, 'retry');
                }
            await this.email.tick();
            await this.retention();
        }
        catch {
            this.metric('worker_unavailable', undefined, undefined, 'retry');
        }
        finally {
            this.busy = false;
        }
    }
    async retention() {
        await this.db.transaction(async (c) => {
            await c.query(`DELETE FROM "MeetingRateLimit" WHERE "expiresAt"<now()-interval '10 minutes'`);
            await c.query(`DELETE FROM "WebinarWebhookEvent" WHERE "receivedAt"<now()-interval '30 days'`);
            // Keep LEFT rows through the event replay window and feature-flag reconnects.
            await c.query(`UPDATE "WebinarPresence" SET state='LEFT',"leftAt"=now() WHERE state='RESERVED' AND "reservedUntil"<now()`);
            await c.query(`DELETE FROM "WebinarEmailOutbox" WHERE status<>'QUEUED' AND "createdAt"<now()-interval '30 days'`);
            await c.query(`DELETE FROM "WebinarEmailOutbox" e USING "WebinarRegistration" r,"Webinar" w WHERE e."registrationId"=r.id AND r."webinarId"=w.id AND COALESCE(w."endedAt",w."cancelledAt",w."scheduledAt")<now()-interval '90 days'`);
            await c.query(`UPDATE "WebinarRegistration" r SET email='',"emailNormalized"='anon:'||r.id::text,"displayName"='',"anonymizedAt"=now(),status='CANCELLED',"tokenVersion"="tokenVersion"+1 FROM "Webinar" w WHERE w.id=r."webinarId" AND r."anonymizedAt" IS NULL AND COALESCE(w."endedAt",w."cancelledAt",w."scheduledAt")<now()-interval '90 days'`);
            await c.query(`DELETE FROM "WebinarRegistration" WHERE "anonymizedAt"<now()-interval '120 days'`);
            if (enabled())
                await c.query(`INSERT INTO "WebinarEmailOutbox" (id,"registrationId",kind) SELECT gen_random_uuid(),r.id,'REMINDER' FROM "WebinarRegistration" r JOIN "Webinar" w ON w.id=r."webinarId" WHERE r.status='REGISTERED' AND r."emailBouncedAt" IS NULL AND w."cancelledAt" IS NULL AND w."endedAt" IS NULL AND w."scheduledAt">now() AND w."scheduledAt"<now()+interval '30 minutes' AND NOT EXISTS(SELECT 1 FROM "WebinarEmailOutbox" e WHERE e."registrationId"=r.id AND e.kind='REMINDER') ON CONFLICT DO NOTHING`);
        });
    }
    onModuleInit() { this.timer = backgroundTimer(() => this.tick(), 30000); }
    onModuleDestroy() { if (this.timer)
        clearInterval(this.timer); }
}
