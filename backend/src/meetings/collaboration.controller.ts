import { MeetingScopeInterceptor } from './meeting-scope.interceptor';
import { Body, Controller, Get, Header, HttpCode, Param, Post, Query, Req, UseFilters, UseInterceptors } from '@nestjs/common';
import { Public } from '../auth/public.decorator';
import { MeetingAuthService } from './meeting-auth.service';
import { MeetingErrorFilter } from './meeting-error.filter';
import { CollaborationService } from './collaboration.service';
type Request = { headers: Record<string, string | undefined> };
@Controller('meetings/:id/collaboration')
@UseFilters(MeetingErrorFilter)
@UseInterceptors(MeetingScopeInterceptor)
export class CollaborationController {
  constructor(private readonly service: CollaborationService, private readonly auth: MeetingAuthService) {}
  @Public() @Get() @Header('Cache-Control', 'private, no-store')
  async read(@Param('id') id: string, @Req() req: Request, @Query('since') since?: string) { return this.service.read(id, await this.auth.resolve(req.headers, id), since); }
  @Public() @Post() @HttpCode(200) @Header('Cache-Control', 'private, no-store')
  async command(@Param('id') id: string, @Req() req: Request, @Body() body: Record<string, unknown>) { return this.service.command(id, await this.auth.resolve(req.headers, id), body); }
  @Public() @Get('assets/:file') @Header('Cache-Control', 'private, no-store')
  async asset(@Param('id') id: string, @Param('file') file: string, @Req() req: Request) { return this.service.asset(id, await this.auth.resolve(req.headers, id), file); }
  @Public() @Post('assets') @HttpCode(200) @Header('Cache-Control', 'private, no-store')
  async upload(@Param('id') id: string, @Req() req: Request, @Body() body: Record<string, unknown>) { return this.service.upload(id, await this.auth.resolve(req.headers, id), body); }
  @Public() @Post('laser') @HttpCode(200) @Header('Cache-Control', 'private, no-store')
  async laser(@Param('id') id: string, @Req() req: Request, @Body() body: Record<string, unknown>) { return this.service.laser(id, await this.auth.resolve(req.headers, id), body); }
  @Public() @Post('moderate') @HttpCode(200) @Header('Cache-Control', 'private, no-store')
  async moderate(@Param('id') id: string, @Req() req: Request, @Body() body: Record<string, unknown>) { return this.service.moderate(id, await this.auth.resolve(req.headers, id), body); }
}
