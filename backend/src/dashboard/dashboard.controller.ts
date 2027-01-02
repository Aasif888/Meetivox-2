import { Controller, Get, Header, Req } from '@nestjs/common';
import { AuthenticatedRequest } from '../auth/clerk-auth.guard';
import { RecordingsService } from '../recordings/recordings.service';
import { RecordingDatabase } from '../recordings/recording-database.service';
import { recordingAccess } from '../recordings/recording-types';

@Controller('dashboard')
export class DashboardController {
  constructor(private readonly recordings: RecordingsService, private readonly db: RecordingDatabase) {}
  @Get()
  @Header('Cache-Control', 'private, no-store')
  async getDashboard(@Req() req: AuthenticatedRequest) {
    const owner = req.identity!.userId;
    let recordingBytes: number | null = null, completedMeetings: number | null = null, upcomingMeetings: number | null = null;
    let periods: Record<string, { completedMeetings: number; meetingHours: number; readySummaries: number }> | undefined;
    let readySummaries: number | null = null;
    try {
      const [totals] = await this.db.query<{ completed: number; upcoming: number }>(`SELECT
        count(*) FILTER (WHERE m."ownerId"=$1 AND m."startedAt" IS NOT NULL AND m."endedAt" IS NOT NULL)::int AS completed,
        count(*) FILTER (WHERE m."startedAt" IS NULL AND m."endedAt" IS NULL AND m."cancelledAt" IS NULL AND (m."expiresAt" IS NULL OR m."expiresAt">now()))::int AS upcoming
        FROM "Meeting" m WHERE m."meetingType"='MEETING' AND (m."ownerId"=$1 OR EXISTS(SELECT 1 FROM "MeetingParticipant" p WHERE p."meetingId"=m.id AND p."userId"=$1 AND p."removedAt" IS NULL))`, [owner]);
      completedMeetings = totals.completed; upcomingMeetings = totals.upcoming; periods = {};
      for (const days of [7, 30, 90]) {
        const [row] = await this.db.query<{ count: number; hours: number }>(`SELECT count(*)::int AS count,
          COALESCE(sum(GREATEST(0,EXTRACT(EPOCH FROM ("endedAt"-"startedAt"))))/3600,0)::float8 AS hours
          FROM "Meeting" WHERE "meetingType"='MEETING' AND "ownerId"=$1 AND "startedAt" IS NOT NULL AND "endedAt">now()-($2::int * interval '1 day')`, [owner, days]);
        periods[days] = { completedMeetings: row.count, meetingHours: Math.round(row.hours * 10) / 10, readySummaries: 0 };
      }
    } catch { completedMeetings = null; upcomingMeetings = null; periods = undefined; }
    try {
      const [total] = await this.db.query<{ count: number }>(`SELECT count(DISTINCT m.id)::int AS count FROM "RecordingSummary" s JOIN "Recording" r ON r.id=s."recordingId" JOIN "Meeting" m ON m.id=r."meetingId" JOIN "MeetingAiRecap" p ON p."meetingId"=m.id WHERE m."meetingType"='MEETING' AND p.enabled AND r."captureKind"=CASE WHEN p.automatic THEN 'AUDIO' ELSE 'VIDEO' END AND s.status='READY' AND r.status='READY' AND (r."expiresAt" IS NULL OR r."expiresAt">now()) AND ${recordingAccess}`,[owner]);
      readySummaries = total.count;
      if (periods) for (const days of [7,30,90]) {
        const [row] = await this.db.query<{ count: number }>(`SELECT count(DISTINCT m.id)::int AS count FROM "RecordingSummary" s JOIN "Recording" r ON r.id=s."recordingId" JOIN "Meeting" m ON m.id=r."meetingId" JOIN "MeetingAiRecap" p ON p."meetingId"=m.id WHERE m."meetingType"='MEETING' AND ${recordingAccess} AND m."endedAt">now()-($2::int * interval '1 day') AND p.enabled AND r."captureKind"=CASE WHEN p.automatic THEN 'AUDIO' ELSE 'VIDEO' END AND s.status='READY' AND r.status='READY' AND (r."expiresAt" IS NULL OR r."expiresAt">now())`,[owner,days]);
        periods[days].readySummaries = row.count;
      }
    } catch { readySummaries = null; periods = undefined; }
    try { recordingBytes = await this.recordings.storageBytes(owner); } catch { /* Unknown must never become zero. */ }
    const connected = completedMeetings !== null;
    return {
      version: 1, state: connected ? (completedMeetings || upcomingMeetings ? 'active' : 'initial') : 'unavailable',
      capabilities: { meetings: connected, scheduling: connected, joining: connected && !!process.env.LIVEKIT_URL, recordings: recordingBytes !== null, summaries: readySummaries !== null, webinars: connected && process.env.WEBINARS_ENABLED === 'true' },
      metrics: { completedMeetings, readySummaries, recordingBytes, upcomingMeetings }, periods,
      availability: {
        meetings: connected ? 'Meetings are stored securely in your workspace.' : 'Meeting data could not be loaded. The workspace database needs to be available.',
        recaps: readySummaries !== null ? 'Meeting audio is processed automatically into a transcript and summary after the meeting ends.' : 'AI recap data could not be loaded. Check database migrations and availability.',
        activity: connected ? 'Completed hosted meetings and their elapsed duration.' : 'Meeting activity could not be loaded.',
      },
    };
  }
}
