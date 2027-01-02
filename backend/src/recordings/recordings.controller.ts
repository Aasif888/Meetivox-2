import { WebinarsService } from '../webinars/webinars.service';
import { RecordingDatabase } from './recording-database.service';
import { ArgumentsHost, BadRequestException, Body, Catch, Controller, Delete, ExceptionFilter, Get, Header, HttpException, HttpCode, Logger, Param, Post, Query, Req, UnauthorizedException, UseFilters, ServiceUnavailableException } from '@nestjs/common';
import { WebhookReceiver, TrackSource, TrackType } from 'livekit-server-sdk';
import { AuthenticatedRequest } from '../auth/clerk-auth.guard';
import { Public } from '../auth/public.decorator';
import { RecordingsService } from './recordings.service';
import { MeetingsService } from '../meetings/meetings.service';

@Catch()
export class RecordingErrorFilter implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost) {
    const status = error instanceof HttpException ? error.getStatus() : 503;
    const message = error instanceof HttpException ? error.message : 'Recording service is unavailable. Please retry shortly.';
    host.switchToHttp().getResponse().setHeader('Cache-Control', 'private, no-store');
    host.switchToHttp().getResponse().status(status).json({ message });
  }
}

@Controller('recordings')
@UseFilters(RecordingErrorFilter)
export class RecordingsController {
  constructor(private readonly recordings: RecordingsService) {}
  @Get()
  @Header('Cache-Control', 'private, no-store')
  list(@Req() req: AuthenticatedRequest, @Query('limit') limit?: string, @Query('cursor') cursor?: string, @Query('scope') scope?: string, @Query('view') view?: string) {
    return this.recordings.list(req.identity!.userId, limit, cursor, scope, view);
  }
  @Post('meetings/:id/start')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  start(@Param('id') id: string, @Req() req: AuthenticatedRequest, @Body() body?: { requestKey?: string }) {
    if (body && (typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some(key => key !== 'requestKey') || body.requestKey !== undefined && typeof body.requestKey !== 'string')) throw new BadRequestException('Invalid recording request.');
    return this.recordings.start(id, req.identity!.userId,body?.requestKey);
  }
  @Get('meetings/:id/sharing')
  @Header('Cache-Control', 'private, no-store')
  sharing(@Param('id') id: string, @Req() req: AuthenticatedRequest) { return this.recordings.sharing(id, req.identity!.userId); }
  @Post('meetings/:id/sharing')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  updateSharing(@Param('id') id: string, @Req() req: AuthenticatedRequest, @Body() body: unknown) {
    if (body === undefined) throw new BadRequestException('Sharing settings are required.');
    return this.recordings.sharing(id, req.identity!.userId, body);
  }
  @Post(':id/stop')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  stop(@Param('id') id: string, @Req() req: AuthenticatedRequest) { return this.recordings.stop(id, req.identity!.userId); }
  @Post(':id/playback')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  playback(@Param('id') id: string, @Req() req: AuthenticatedRequest) { return this.recordings.link(id, req.identity!.userId, false); }
  @Post(':id/download')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  download(@Param('id') id: string, @Req() req: AuthenticatedRequest) { return this.recordings.link(id, req.identity!.userId, true); }
  @Delete(':id')
  @Header('Cache-Control', 'private, no-store')
  remove(@Param('id') id: string, @Req() req: AuthenticatedRequest) { return this.recordings.remove(id, req.identity!.userId); }
}

@Controller('webhooks/livekit')
@UseFilters(RecordingErrorFilter)
export class RecordingWebhookController {
  private readonly logger = new Logger(RecordingWebhookController.name);
  constructor(private readonly recordings: RecordingsService, private readonly meetings: MeetingsService, private readonly db: RecordingDatabase, private readonly webinars: WebinarsService) {}
  @Public()
  @Post()
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  async webhook(@Req() req: { rawBody?: Buffer; headers: { authorization?: string } }) {
    const { LIVEKIT_API_KEY: key, LIVEKIT_API_SECRET: secret } = process.env;
    if (!key || !secret) throw new ServiceUnavailableException('Recording webhooks are not configured.');
    if (!req.rawBody || !req.headers.authorization) throw new UnauthorizedException('A signed webhook is required.');
    let event;
    try { event = await new WebhookReceiver(key, secret).receive(req.rawBody.toString('utf8'), req.headers.authorization); }
    catch { throw new UnauthorizedException('Webhook signature verification failed.'); }
    this.logger.log(JSON.stringify({ event: 'livekit.webhook.verified', type: event.event, eventId: event.id, rawBodyBytes: req.rawBody.length }));
    if (event.room?.name && event.participant?.identity && event.track?.type === TrackType.AUDIO &&
      event.track.source === TrackSource.MICROPHONE && !event.track.muted &&
      ['track_published','track_unpublished'].includes(event.event)) {
      await this.recordings.microphoneObserved(event.room.name, [event.participant.identity]);
    }
    if (['egress_started', 'egress_updated', 'egress_ended'].includes(event.event) && event.egressInfo) {
      if (!event.id) throw new UnauthorizedException('Webhook event identifier is required.');
      await this.recordings.applyEgress(event.egressInfo, event.id);
    }
    if (event.room?.name && ['room_finished','participant_joined','participant_left'].includes(event.event)) {
      const owner = await this.db.findRoomOwnerByName(event.room.name);
      if (owner?.meetingType === 'WEBINAR') await this.webinars.webhook(owner.id,event);
      else {
        if (event.event === 'room_finished') await this.recordings.roomFinished(event.room.name);
        if (event.event !== 'room_finished' && event.participant?.identity && event.participant.kind !== 2 && !event.participant.permission?.recorder)
          await this.meetings.participantEvent(event.room.name,event.participant.identity,event.participant.sid,event.event === 'participant_joined');
      }
    }
    this.logger.log(JSON.stringify({ event: 'livekit.webhook.handled', type: event.event, eventId: event.id }));
    return { received: true };
  }
}
