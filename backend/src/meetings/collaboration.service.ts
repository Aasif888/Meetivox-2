import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { PoolClient } from 'pg';
import { RecordingDatabase } from '../recordings/recording-database.service';
import { MeetingsService } from './meetings.service';
import { MeetingRoomService } from './meeting-room.service';
import { Meeting, Principal } from './meeting-types';
import { applyCommand, canDraw, CollaborationState, initialState, shortText } from './collaboration-state';
import { requireUuid } from '../recordings/recordings.service';
import { TrackSource } from 'livekit-server-sdk';

type Access = { meeting: Meeting & { recapAudience: string }; host: boolean; name: string };
type Snapshot = { version: number; state: CollaborationState };
@Injectable()
export class CollaborationService {
  private lasers = new Map<string, { actor: string; name: string; pageId: string; x: number; y: number; until: number }>();
  constructor(private readonly db: RecordingDatabase, private readonly meetings: MeetingsService, private readonly rooms: MeetingRoomService) {}

  private async access(client: PoolClient, id: string, principal: Principal | null, write: boolean): Promise<Access> {
    requireUuid(id);
    // The same lock serializes removal, permission changes and board writes.
    const meeting = await this.db.findMeetingById(id,client,true) as Access['meeting'];
    if (!meeting) throw new NotFoundException('Meeting content is unavailable.');
    if (!principal) throw new ForbiddenException('Join this meeting to access its content.');
    const { rows: members } = await client.query<{ joinedAt: Date | null; removedAt: Date | null; leftAt: Date | null; displayName: string }>('SELECT * FROM "MeetingParticipant" WHERE "meetingId"=$1 AND "userId"=$2', [id, principal.id]);
    let member = members[0]; const host = meeting.ownerId === principal.id;
    // A delayed/missing webhook must not lock a connected attendee out of chat
    // and the board. Verify presence with LiveKit, never with a client claim.
    if (!host && member && !member.removedAt && (!member.joinedAt || member.leftAt) && !meeting.endedAt && !meeting.cancelledAt) {
      const connected = await this.rooms.participant(meeting.roomName, principal.id);
      if (connected?.identity === principal.id && connected.sid) {
        member = (await client.query<typeof member>(`UPDATE "MeetingParticipant" SET "joinedAt"=COALESCE("joinedAt",now()),"leftAt"=NULL,"participantSid"=$3,"reservedUntil"=NULL WHERE "meetingId"=$1 AND "userId"=$2 AND "removedAt" IS NULL RETURNING *`, [id, principal.id, connected.sid])).rows[0];
      }
    }
    if (member?.removedAt || (!host && !member?.joinedAt)) throw new ForbiddenException('Meeting content is unavailable.');
    if (write && (meeting.endedAt || meeting.cancelledAt || (!host && member?.leftAt))) throw new ForbiddenException('Join an active meeting to make changes.');
    if (!write && meeting.endedAt && !host && meeting.recapAudience !== 'JOINED') throw new ForbiddenException('The host has not shared these notes.');
    return { meeting, host, name: member?.displayName || principal.name || meeting.hostName || 'Participant' };
  }
  private async snapshot(client: PoolClient, id: string): Promise<Snapshot> {
    await client.query('INSERT INTO "MeetingCollaboration" ("meetingId",state) VALUES ($1,$2::jsonb) ON CONFLICT DO NOTHING', [id, JSON.stringify(initialState())]);
    return (await client.query<Snapshot>('SELECT version,state FROM "MeetingCollaboration" WHERE "meetingId"=$1 FOR UPDATE', [id])).rows[0];
  }
  async read(id: string, principal: Principal | null, since?: string) {
    return this.db.transaction(async client => {
      const access = await this.access(client, id, principal, false);
      const snapshot = await this.snapshot(client, id);
      const assetIds = (await client.query<{ id: string }>('SELECT id FROM "MeetingBoardAsset" WHERE "meetingId"=$1', [id])).rows.map(row => row.id);
      const captures = (await client.query<{ captureKind: string; status: string }>(`SELECT DISTINCT ON ("captureKind") "captureKind",status FROM "Recording" WHERE "meetingId"=$1 ORDER BY "captureKind","createdAt" DESC`,[id])).rows;
      const now = Date.now();
      for (const [key, laser] of this.lasers) if (laser.until < now) this.lasers.delete(key);
      return { version: snapshot.version, state: String(snapshot.version) === since ? undefined : snapshot.state,
        videoRecording: captures.some(row => row.captureKind === 'VIDEO' && row.status === 'RECORDING'),
        audioStatus: captures.find(row => row.captureKind === 'AUDIO')?.status ?? 'STARTING',
        hostId: access.meeting.ownerId, isHost: access.host, readOnly: !!(access.meeting.endedAt || access.meeting.cancelledAt), assetIds,
        canDraw: !access.meeting.endedAt && !access.meeting.cancelledAt && canDraw(snapshot.state, principal!.id, access.host),
        lasers: [...this.lasers.entries()].filter(([key]) => key.startsWith(id + ':')).map(([, value]) => value) };
    });
  }
  async command(id: string, principal: Principal | null, command: Record<string, unknown>) {
    if (!command || typeof command !== 'object' || Array.isArray(command)) throw new BadRequestException('Invalid command.');
    requireUuid(String(command.id ?? ''));
    await this.meetings.rateLimit(`collaboration:${id}:${principal?.id}`, 180);
    return this.db.transaction(async client => {
      const access = await this.access(client, id, principal, true);
      const snapshot = await this.snapshot(client, id);
      const { rows: prior } = await client.query<{ actorId: string }>('SELECT "actorId" FROM "MeetingOperation" WHERE "meetingId"=$1 AND id=$2', [id, command.id]);
      if (prior.length) {
        if (prior[0].actorId !== principal!.id) throw new ForbiddenException('Invalid command identifier.');
        return snapshot;
      }
      if (command.kind === 'spotlight') {
        if (!access.host) throw new ForbiddenException('Only the host can spotlight a participant.');
        if (command.target !== null && command.target !== access.meeting.ownerId) {
          if (typeof command.target !== 'string' || command.target.length > 256) throw new BadRequestException('Choose a valid participant.');
          const target = (await client.query('SELECT "userId" FROM "MeetingParticipant" WHERE "meetingId"=$1 AND "userId"=$2 AND "joinedAt" IS NOT NULL AND "leftAt" IS NULL AND "removedAt" IS NULL', [id,command.target])).rows;
          if (!target.length) throw new BadRequestException('Choose a participant who is still in this meeting.');
        }
      }
      applyCommand(snapshot.state, command, principal!.id, access.name, access.host, snapshot.version + 1);
      // Reject references to unvalidated or cross-meeting image data.
      if (command.kind === 'elements') {
        const ids = (command.changes as { element: { type: string; fileId?: string } }[]).filter(change => change.element.type === 'image').map(change => change.element.fileId);
        if (ids.length) {
          const files = (await client.query<{ id: string }>('SELECT id FROM "MeetingBoardAsset" WHERE "meetingId"=$1 AND id=ANY($2::text[])', [id, ids])).rows;
          if (ids.some(file => !files.some(row => row.id === file))) throw new BadRequestException('Upload this image before adding it to the board.');
        }
      }
      if (JSON.stringify(snapshot.state).length > 6000000) throw new BadRequestException('This board has reached its size limit.');
      await client.query('UPDATE "MeetingCollaboration" SET version=version+1,state=$2::jsonb,"updatedAt"=now() WHERE "meetingId"=$1', [id, JSON.stringify(snapshot.state)]);
      await client.query('INSERT INTO "MeetingOperation" ("meetingId",id,"actorId") VALUES ($1,$2,$3)', [id, command.id, principal!.id]);
      return { version: snapshot.version + 1, state: snapshot.state };
    });
  }
  async asset(id: string, principal: Principal | null, fileId: string) {
    return this.db.transaction(async client => {
      await this.access(client, id, principal, false);
      const row = (await client.query<{ dataUrl: string }>('SELECT "dataUrl" FROM "MeetingBoardAsset" WHERE "meetingId"=$1 AND id=$2', [id, fileId])).rows[0];
      if (!row) throw new NotFoundException('Image unavailable.');
      return { id: fileId, dataURL: row.dataUrl, mimeType: row.dataUrl.startsWith('data:image/png') ? 'image/png' : 'image/jpeg', created: 0 };
    });
  }
  async upload(id: string, principal: Principal | null, body: Record<string, unknown>) {
    await this.meetings.rateLimit(`board-image:${id}:${principal?.id}`, 12);
    const data = body?.dataURL;
    // The browser decodes/downsizes JPEGs and re-encodes all inputs as PNG.
    if (typeof data !== 'string' || data.length > 700000 || !/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(data)) throw new BadRequestException('Use a validated PNG under 500 KB.');
    const bytes = Buffer.from(data.slice(data.indexOf(',') + 1), 'base64');
    const png = data.startsWith('data:image/png');
    if (bytes.length < 24 || (png ? bytes.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' : bytes.subarray(0, 3).toString('hex') !== 'ffd8ff')) throw new BadRequestException('Invalid image file.');
    if (bytes.length < 45 || bytes.toString('ascii', 12, 16) !== 'IHDR' || bytes.toString('ascii', bytes.length - 8, bytes.length - 4) !== 'IEND' || !bytes.readUInt32BE(16) || !bytes.readUInt32BE(20) || bytes.readUInt32BE(16) > 4096 || bytes.readUInt32BE(20) > 4096) throw new BadRequestException('Invalid PNG dimensions or file structure.');
    const fileId = createHash('sha256').update(bytes).digest('hex');
    return this.db.transaction(async client => {
      const access = await this.access(client, id, principal, true); const { state } = await this.snapshot(client, id);
      if (!canDraw(state, principal!.id, access.host)) throw new ForbiddenException('Drawing is not allowed.');
      const { rows } = await client.query<{ total: string }>('SELECT COALESCE(sum(bytes),0)::text AS total FROM "MeetingBoardAsset" WHERE "meetingId"=$1', [id]);
      if (Number(rows[0].total) + bytes.length > 12000000) throw new BadRequestException('This board has reached its image storage limit.');
      await client.query('INSERT INTO "MeetingBoardAsset" ("meetingId",id,"dataUrl",bytes) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING', [id, fileId, data, bytes.length]);
      return { id: fileId, dataURL: data, mimeType: png ? 'image/png' : 'image/jpeg', created: Date.now() };
    });
  }
  async laser(id: string, principal: Principal | null, input: Record<string, unknown>) {
    return this.db.transaction(async client => {
      const access = await this.access(client, id, principal, true); const { state } = await this.snapshot(client, id);
      if (!canDraw(state, principal!.id, access.host)) throw new ForbiddenException('Drawing is not allowed.');
      if (!state.pages.some(page => page.id === input.pageId) || typeof input.x !== 'number' || typeof input.y !== 'number' || !Number.isFinite(input.x) || !Number.isFinite(input.y) || Math.abs(input.x) > 100000 || Math.abs(input.y) > 100000) throw new BadRequestException('Invalid pointer.');
      // Transient data is never persisted with the board. Bound memory and rate.
      const key = id + ':' + principal!.id; const previous = this.lasers.get(key);
      if (previous && previous.until - Date.now() > 700) return { received: true };
      if (this.lasers.size > 1000) for (const [key, value] of this.lasers) if (value.until < Date.now()) this.lasers.delete(key);
      if (this.lasers.size < 1000) this.lasers.set(key, { actor: principal!.id, name: access.name, pageId: String(input.pageId), x: input.x, y: input.y, until: Date.now() + 1000 });
      return { received: true };
    });
  }
  async moderate(id: string, principal: Principal | null, body: Record<string, unknown>) {
    const action = String(body.action); const target = typeof body.target === 'string' ? shortText(body.target, 128) : '';
    if (!['mute','mute-all','remove'].includes(action)) throw new BadRequestException('Unsupported moderation action.');
    const meeting = await this.db.transaction(async client => {
      const access = await this.access(client, id, principal, true);
      if (!access.host) throw new ForbiddenException('Only the host can moderate this meeting.');
      if (target === principal!.id) throw new BadRequestException('Use your own media controls.');
      if (action === 'remove') {
        if (!target) throw new BadRequestException('Choose a participant.');
        await client.query('UPDATE "MeetingParticipant" SET "removedAt"=now() WHERE "meetingId"=$1 AND "userId"=$2', [id, target]);
        this.lasers.delete(id + ':' + target);
      }
      return access.meeting;
    });
    if (action === 'remove') await this.rooms.remove(meeting.roomName, target);
    else {
      const people = await this.rooms.participants(meeting.roomName);
      for (const person of people.filter(person => person.identity !== principal!.id && (action === 'mute-all' || person.identity === target))) {
        for (const track of person.tracks.filter(track => track.source === TrackSource.MICROPHONE)) await this.rooms.mute(meeting.roomName, person.identity, track.sid);
      }
    }
    return { completed: true };
  }
}
