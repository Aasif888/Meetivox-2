import { Body, Controller, Get, Header, Param, Post, Req, UseFilters } from '@nestjs/common';
import { AuthenticatedRequest } from '../auth/clerk-auth.guard';
import { Public } from '../auth/public.decorator';
import { RecordingErrorFilter } from '../recordings/recordings.controller';
import { RecapsService } from './recaps.service';

@Controller('recordings/meetings/:id/recap')
@UseFilters(RecordingErrorFilter)
export class MeetingRecapsController {
  constructor(private readonly recaps: RecapsService) {}
  @Get() @Header('Cache-Control','private, no-store')
  get(@Param('id') id: string,@Req() req: AuthenticatedRequest) { return this.recaps.get(id,req.identity!.userId); }
  @Post() @Header('Cache-Control','private, no-store')
  configure(@Param('id') id: string,@Req() req: AuthenticatedRequest,@Body() body: unknown) { return this.recaps.configure(id,req.identity!.userId,body); }
}
@Controller('webinars/:id/ai-recap')
@UseFilters(RecordingErrorFilter)
export class WebinarRecapsController {
  constructor(private readonly recaps: RecapsService) {}
  @Get() @Header('Cache-Control','private, no-store')
  async get(@Param('id') id: string,@Req() req: AuthenticatedRequest) { return this.recaps.get(await this.recaps.webinarMeeting(id,req.identity!.userId),req.identity!.userId,'WEBINAR'); }
  @Post() @Header('Cache-Control','private, no-store')
  async configure(@Param('id') id: string,@Req() req: AuthenticatedRequest,@Body() body: unknown) { return this.recaps.configure(await this.recaps.webinarMeeting(id,req.identity!.userId),req.identity!.userId,body,'WEBINAR'); }
}
@Public()
@Controller('public/webinars/:slug/ai-summary')
@UseFilters(RecordingErrorFilter)
export class PublicSummaryController {
  constructor(private readonly recaps: RecapsService) {}
  @Get() @Header('Cache-Control','no-store')
  get(@Param('slug') slug: string) { return this.recaps.publicSummary(slug); }
}
