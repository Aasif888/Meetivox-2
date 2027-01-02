import { BadRequestException, ConflictException, ForbiddenException, HttpException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { RecordingDatabase } from '../recordings/recording-database.service';
import { requireUuid } from '../recordings/recordings.service';
import { fields, Registration, tokenRegistration, verifyAccess, Webinar } from './webinar-core';
import { WebinarRoomService } from './webinar-room.service';

type Access = { owner: string } | { token: string };
type Event = Webinar & { chatEnabled: boolean };
function content(value: unknown, max: number) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) throw new BadRequestException(`Enter between 1 and ${max} characters.`);
  return value.trim();
}
function flag(value: unknown) { if (typeof value !== 'boolean') throw new BadRequestException('A true or false value is required.'); return value; }

@Injectable()
export class WebinarEngagementService {
  private readonly logger = new Logger(WebinarEngagementService.name);
  constructor(private readonly db: RecordingDatabase, private readonly rooms: WebinarRoomService) {}

  async request(key: string, access: Access, command?: unknown) {
    const v = command === undefined ? null : fields(command, ['action', 'id', 'text', 'options', 'value', 'choice']);
    let changedMeeting: string | undefined;
    const result = await this.db.transaction(async c => {
      const host = 'owner' in access;
      if (host) requireUuid(key);
      else if (!/^webinar-[a-z0-9]{8}$/.test(key)) throw new NotFoundException('Webinar not found.');
      // Commands share the same event lock as removal/end, preventing writes after revocation.
      const w = (await c.query<Event>(`SELECT * FROM "Webinar" WHERE ${host ? 'id=$1 AND "ownerId"=$2' : 'slug=$1'}${v ? ' FOR UPDATE' : ''}`, host ? [key, access.owner] : [key])).rows[0];
      if (!w) throw new NotFoundException('Webinar not found.');
      let registrationId: string | null = null;
      if (!host) {
        registrationId = tokenRegistration(access.token);
        const r = (await c.query<Registration>(`SELECT * FROM "WebinarRegistration" WHERE id=$1 AND "webinarId"=$2`, [registrationId, w.id])).rows[0];
        if (!r) throw new ForbiddenException('This access link is unavailable.');
        verifyAccess(access.token, w, r);
        const present = (await c.query(`SELECT id FROM "WebinarPresence" WHERE "registrationId"=$1 AND "webinarId"=$2 AND (state='ACTIVE' OR (state='RESERVED' AND "reservedUntil">now()))`, [registrationId, w.id])).rows.length;
        if (!present) throw new ForbiddenException('Join the webinar before opening its conversation.');
      }
      if (!w.startedAt || w.endedAt || w.endingAt || w.cancelledAt || Date.now() < new Date(w.scheduledAt).getTime()) throw new ConflictException('The webinar conversation is not open.');
      if (v) {
        const rateKey = `engagement:${w.id}:${registrationId || 'host'}`;
        const rate = (await c.query<{count:number}>(`INSERT INTO "MeetingRateLimit" (key,count,"expiresAt") VALUES($1,1,now()+interval '1 minute') ON CONFLICT(key) DO UPDATE SET count=CASE WHEN "MeetingRateLimit"."expiresAt"<now() THEN 1 ELSE "MeetingRateLimit".count+1 END,"expiresAt"=CASE WHEN "MeetingRateLimit"."expiresAt"<now() THEN EXCLUDED."expiresAt" ELSE "MeetingRateLimit"."expiresAt" END RETURNING count`, [rateKey])).rows[0];
        if (rate.count > (host ? 60 : 30)) throw new HttpException('Too many actions. Please wait a minute.', 429);
        await this.command(c, w, registrationId, v);
        changedMeeting = w.meetingId;
      }
      return this.snapshot(c, w, registrationId);
    });
    // Send only after commit. Viewers intentionally cannot publish LiveKit data.
    // A notification failure must not undo a saved message or invite a duplicate retry.
    if (changedMeeting) {
      try {
        const meeting = await this.db.findWebinarMeetingById(changedMeeting);
        if (meeting) await this.rooms.engagementChanged(meeting.roomName);
      } catch {
        this.logger.warn('Webinar update notification unavailable; clients will refresh automatically.');
      }
    }
    return result;
  }

  private async command(c: PoolClient, w: Event, actor: string | null, v: Record<string, unknown>) {
    const host = actor === null, action = v.action;
    if (typeof action !== 'string') throw new BadRequestException('Choose an action.');
    if (['chat-setting','delete','pin','answer','poll-create','poll-close','poll-results'].includes(action) && !host) throw new ForbiddenException('Only the host can do this.');
    if (action === 'chat-setting') {
      w.chatEnabled = flag(v.value);
      await c.query(`UPDATE "Webinar" SET "chatEnabled"=$2 WHERE id=$1`, [w.id, w.chatEnabled]); return;
    }
    if (!['chat','question','delete','pin','answer','upvote','poll-create','poll-close','poll-results','vote'].includes(action)) throw new BadRequestException('Unknown conversation action.');
    requireUuid(String(v.id || ''));
    if (action === 'chat' || action === 'question') {
      if (action === 'chat' && !host && !w.chatEnabled) throw new ForbiddenException('The host has paused attendee chat.');
      const kind = action === 'chat' ? 'CHAT' : 'QUESTION', body = content(v.text, action === 'chat' ? 2000 : 1000);
      const count = (await c.query<{count:number}>(`SELECT count(*)::int AS count FROM "WebinarMessage" WHERE "webinarId"=$1 AND kind=$2`, [w.id, kind])).rows[0].count;
      if (count >= (kind === 'CHAT' ? 2000 : 200)) throw new ConflictException('This session has reached its conversation limit.');
      await c.query(`INSERT INTO "WebinarMessage" (id,"webinarId","registrationId",kind,body) VALUES($1,$2,$3,$4,$5) ON CONFLICT(id) DO NOTHING`, [v.id, w.id, actor, kind, body]); return;
    }
    if (['delete','pin','answer','upvote'].includes(action)) {
      const message = (await c.query<{kind:string}>(`SELECT kind FROM "WebinarMessage" WHERE id=$1 AND "webinarId"=$2`, [v.id, w.id])).rows[0];
      if (!message) throw new NotFoundException('Message not found.');
      if (action === 'delete') { await c.query(`DELETE FROM "WebinarMessage" WHERE id=$1 AND "webinarId"=$2`, [v.id,w.id]); return; }
      if (action === 'pin') {
        if (message.kind !== 'CHAT') throw new BadRequestException('Only chat messages can be pinned.');
        const value = flag(v.value);
        if (value) await c.query(`UPDATE "WebinarMessage" SET pinned=false WHERE "webinarId"=$1 AND pinned`, [w.id]);
        await c.query(`UPDATE "WebinarMessage" SET pinned=$2 WHERE id=$1`, [v.id,value]); return;
      }
      if (message.kind !== 'QUESTION') throw new BadRequestException('Choose a question.');
      if (action === 'answer') { await c.query(`UPDATE "WebinarMessage" SET answered=$2 WHERE id=$1`, [v.id,flag(v.value)]); return; }
      if (!actor) throw new ForbiddenException('Only attendees vote on questions.');
      if (flag(v.value)) await c.query(`INSERT INTO "WebinarQuestionVote" ("messageId","registrationId") VALUES($1,$2) ON CONFLICT DO NOTHING`, [v.id,actor]);
      else await c.query(`DELETE FROM "WebinarQuestionVote" WHERE "messageId"=$1 AND "registrationId"=$2`, [v.id,actor]);
      return;
    }
    if (action === 'poll-create') {
      const question = content(v.text,240);
      if (!Array.isArray(v.options) || v.options.length < 2 || v.options.length > 6) throw new BadRequestException('Add between 2 and 6 options.');
      const options = v.options.map(o => content(o,100));
      if (new Set(options.map(o => o.toLowerCase())).size !== options.length) throw new BadRequestException('Poll options must be different.');
      const polls = (await c.query<{id:string;closed:boolean}>(`SELECT id,closed FROM "WebinarPoll" WHERE "webinarId"=$1`, [w.id])).rows;
      if (polls.some(p => p.id === v.id)) return;
      if (polls.length >= 30) throw new ConflictException('This session has reached its 30-poll limit.');
      if (polls.some(p => !p.closed)) throw new ConflictException('Close the current poll before starting another.');
      await c.query(`INSERT INTO "WebinarPoll" (id,"webinarId",question,options) VALUES($1,$2,$3,$4::jsonb)`, [v.id,w.id,question,JSON.stringify(options)]); return;
    }
    const poll = (await c.query<{options:string[];closed:boolean}>(`SELECT options,closed FROM "WebinarPoll" WHERE id=$1 AND "webinarId"=$2`, [v.id,w.id])).rows[0];
    if (!poll) throw new NotFoundException('Poll not found.');
    if (action === 'poll-close') { await c.query(`UPDATE "WebinarPoll" SET closed=true WHERE id=$1`, [v.id]); return; }
    if (action === 'poll-results') { await c.query(`UPDATE "WebinarPoll" SET "showResults"=$2 WHERE id=$1`, [v.id,flag(v.value)]); return; }
    if (!actor) throw new ForbiddenException('Only attendees can vote.');
    if (poll.closed) throw new ConflictException('This poll has closed.');
    if (!Number.isInteger(v.choice) || Number(v.choice)<0 || Number(v.choice)>=poll.options.length) throw new BadRequestException('Choose a valid option.');
    // One immutable vote per registration, including retries and concurrent tabs.
    await c.query(`INSERT INTO "WebinarPollVote" ("pollId","registrationId",choice) VALUES($1,$2,$3) ON CONFLICT DO NOTHING`, [v.id,actor,v.choice]);
  }

  private async snapshot(c: PoolClient, w: Event, actor: string | null) {
    const messages = (await c.query(`SELECT m.id,m.kind,m.body,m.pinned,m.answered,m."createdAt",CASE WHEN m."registrationId" IS NULL THEN COALESCE(NULLIF(w."hostName",''),'Host') ELSE COALESCE(NULLIF(r."displayName",''),'Attendee') END AS name,(m."registrationId" IS NULL) AS host,(SELECT count(*)::int FROM "WebinarQuestionVote" q WHERE q."messageId"=m.id) AS votes,EXISTS(SELECT 1 FROM "WebinarQuestionVote" q WHERE q."messageId"=m.id AND q."registrationId"=$2) AS voted FROM "WebinarMessage" m JOIN "Webinar" w ON w.id=m."webinarId" LEFT JOIN "WebinarRegistration" r ON r.id=m."registrationId" WHERE m."webinarId"=$1 AND (m.kind='QUESTION' OR m.pinned OR m.id IN (SELECT id FROM "WebinarMessage" WHERE "webinarId"=$1 AND kind='CHAT' ORDER BY "createdAt" DESC,id DESC LIMIT 100)) ORDER BY m."createdAt",m.id`, [w.id,actor])).rows;
    const polls = (await c.query<{id:string;question:string;options:string[];closed:boolean;showResults:boolean;createdAt:Date}>(`SELECT id,question,options,closed,"showResults","createdAt" FROM "WebinarPoll" WHERE "webinarId"=$1 ORDER BY "createdAt" DESC,id DESC LIMIT 30`, [w.id])).rows;
    const ids=polls.map(p=>p.id);
    const own=(await c.query<{pollId:string;choice:number}>(`SELECT "pollId",choice FROM "WebinarPollVote" WHERE "pollId"=ANY($1::uuid[]) AND "registrationId"=$2`,[ids,actor])).rows;
    const visible=polls.filter(p=>actor===null||p.showResults).map(p=>p.id);
    const counts=(await c.query<{pollId:string;choice:number;count:number}>(`SELECT "pollId",choice,count(*)::int AS count FROM "WebinarPollVote" WHERE "pollId"=ANY($1::uuid[]) GROUP BY "pollId",choice`,[visible])).rows;
    const result=polls.map(p=>({...p,choice:own.find(v=>v.pollId===p.id)?.choice??null,counts:actor===null||p.showResults?p.options.map((_,i)=>counts.find(v=>v.pollId===p.id&&v.choice===i)?.count||0):null}));
    return {chatEnabled:w.chatEnabled,messages,polls:result};
  }
}
