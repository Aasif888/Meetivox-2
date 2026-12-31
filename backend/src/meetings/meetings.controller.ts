import { MeetingScopeInterceptor } from './meeting-scope.interceptor';
import { BadRequestException, Body, Controller, Get, Header, HttpCode, Param, Post, Query, Req, UseFilters, UseInterceptors } from '@nestjs/common';
import { AuthenticatedRequest } from '../auth/clerk-auth.guard';
import { Public } from '../auth/public.decorator';
import { MeetingErrorFilter } from './meeting-error.filter';
import { MeetingAuthService } from './meeting-auth.service';
import { MeetingsService } from './meetings.service';

@Controller('meetings')
@UseFilters(MeetingErrorFilter)
@UseInterceptors(MeetingScopeInterceptor)
export class MeetingsController {
  constructor(
    private readonly meetings: MeetingsService,
    private readonly auth: MeetingAuthService,
  ) {}

  @Post()
  @Header('Cache-Control', 'private, no-store')
  async create(@Req() req: AuthenticatedRequest, @Body() body: Record<string, unknown>) {
    const principal = req.identity ? { id: req.identity.userId, name: null, guest: false } : null;
    return this.meetings.create(principal, body);
  }

  @Get()
  @Header('Cache-Control', 'private, no-store')
  async list(@Req() req: AuthenticatedRequest, @Query('view') view?: string, @Query('cursor') cursor?: string) {
    const principal = req.identity ? { id: req.identity.userId, name: null, guest: false } : null;
    return this.meetings.list(principal, view, cursor);
  }

  @Public()
  @Get(':id/status')
  @Header('Cache-Control', 'private, no-store')
  async status(
    @Param('id') id: string,
    @Req() req: { headers: Record<string, string | undefined> },
    @Query('heartbeat') heartbeat?: string,
  ) {
    const principal = await this.auth.resolve(req.headers, id);
    return this.meetings.status(id, principal, heartbeat === 'true');
  }

  @Public()
  @Post(':id/join')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  async join(@Param('id') id: string, @Req() req: { headers: Record<string, string | undefined> }) {
    const principal = await this.auth.resolve(req.headers, id);
    return this.meetings.join(id, principal);
  }

  @Public()
  @Post(':id/guest')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  async guest(
    @Param('id') id: string,
    @Body() body: Record<string, unknown>,
    @Req() req: { headers: Record<string, string | undefined>; socket: { remoteAddress?: string } },
  ) {
    await this.meetings.rateLimit(`guest:${id}:${req.socket.remoteAddress}`, 15);
    const principal = await this.auth.resolve(req.headers, id);
    return this.meetings.guest(id, body, principal);
  }

  @Public()
  @Post(':id/unlock')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  async unlock(
    @Param('id') id: string,
    @Body('passcode') passcode: unknown,
    @Req() req: { headers: Record<string, string | undefined> },
  ) {
    const principal = await this.auth.resolve(req.headers, id);
    await this.meetings.rateLimit(`unlock:${id}:${principal?.id ?? 'anonymous'}`, 10);
    return this.meetings.unlock(id, principal, passcode);
  }

  @Public()
  @Post(':id/cancel')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  async cancel(@Param('id') id: string, @Req() req: { headers: Record<string, string | undefined> }) {
    const principal = await this.auth.resolve(req.headers, id);
    return this.meetings.cancel(id, principal);
  }

  @Get(':id/waiting')
  @Header('Cache-Control', 'private, no-store')
  async waiting(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    const principal = req.identity ? { id: req.identity.userId, name: null, guest: false } : null;
    return this.meetings.waiting(id, principal);
  }

  @Post(':id/decide')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  async decide(
    @Param('id') id: string,
    @Body() body: Record<string, unknown>,
    @Req() req: AuthenticatedRequest,
  ) {
    const principal = req.identity ? { id: req.identity.userId, name: null, guest: false } : null;
    return this.meetings.decide(id, principal, body);
  }

  @Post(':id/end')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  async end(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    const principal = req.identity ? { id: req.identity.userId, name: null, guest: false } : null;
    return this.meetings.end(id, principal);
  }

  @Post(':id/record/notice')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  async recordNotice(@Param('id') id: string, @Req() req: AuthenticatedRequest, @Body() body?: {enable?:boolean}) {
    const principal = req.identity ? { id: req.identity.userId, name: null, guest: false } : null;
    if (body?.enable !== undefined && typeof body.enable !== 'boolean') throw new BadRequestException('Invalid recording preference.');
    return this.meetings.recordNotice(id, principal, body?.enable === true);
  }
  @Post(':id/connected')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  connected(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    return this.meetings.connected(id, req.identity ? { id: req.identity.userId, name: null, guest: false } : null);
  }
  @Public()
  @Post(':id/microphone-activity')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  async microphoneActivity(@Param('id') id: string, @Req() req: { headers: Record<string, string | undefined> }) {
    const principal = await this.auth.resolve(req.headers, id);
    await this.meetings.rateLimit(`microphone:${id}:${principal?.id ?? 'anonymous'}`, 60);
    return this.meetings.microphoneActivity(id, principal);
  }
  @Get(':id/recording')
  @Header('Cache-Control', 'private, no-store')
  recording(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    return this.meetings.recording(id, req.identity ? { id: req.identity.userId, name: null, guest: false } : null);
  }
}
