import { ArgumentsHost, Body, Catch, Controller, Delete, ExceptionFilter, Get, Header, HttpCode, HttpException, Param, Patch, Post, Query, Req, UseFilters } from '@nestjs/common';
import { AuthenticatedRequest } from '../auth/clerk-auth.guard';
import { Public } from '../auth/public.decorator';
import { WebinarsService } from './webinars.service';
import { WebinarEmailService } from './webinar-email.service';
import { fields } from './webinar-core';
@Catch()
export class WebinarErrorFilter implements ExceptionFilter {
    catch(error: unknown, host: ArgumentsHost) {
        host.switchToHttp().getResponse().setHeader('Cache-Control', 'private, no-store');
        host.switchToHttp().getResponse().status(error instanceof HttpException ? error.getStatus() : 503).json({ message: error instanceof HttpException ? error.message : 'Webinars are temporarily unavailable. Please retry.' });
    }
}
@Controller('webinars')
@UseFilters(WebinarErrorFilter)
export class WebinarsController {
    constructor(private readonly webinars: WebinarsService, private readonly email: WebinarEmailService) { }
    @Get('setup')
    @Header('Cache-Control', 'private, no-store')
    setup() { return this.email.setup(); }
    @Get()
    @Header('Cache-Control', 'private, no-store')
    list(
    @Req()
    r: AuthenticatedRequest, 
    @Query('view')
    view?: string, 
    @Query('cursor')
    cursor?: string) { return this.webinars.list(r.identity!.userId, view, cursor); }
    @Post()
    create(
    @Req()
    r: AuthenticatedRequest, 
    @Body()
    body: unknown) { return this.webinars.create(r.identity!.userId, body); }
    @Get(':id')
    @Header('Cache-Control', 'private, no-store')
    get(
    @Param('id')
    id: string, 
    @Req()
    r: AuthenticatedRequest) { return this.webinars.owner(id, r.identity!.userId); }
    @Patch(':id')
    update(
    @Param('id')
    id: string, 
    @Req()
    r: AuthenticatedRequest, 
    @Body()
    body: unknown) { return this.webinars.update(id, r.identity!.userId, body); }
    @Post(':id/start')
    @Header('Cache-Control', 'private, no-store')
    start(
    @Param('id')
    id: string, 
    @Req()
    r: AuthenticatedRequest) { return this.webinars.start(id, r.identity!.userId); }
    @Post(':id/host-token')
    @Header('Cache-Control', 'private, no-store')
    hostToken(
    @Param('id')
    id: string, 
    @Req()
    r: AuthenticatedRequest) { return this.webinars.start(id, r.identity!.userId); }
    @Post(':id/end')
    end(
    @Param('id')
    id: string, 
    @Req()
    r: AuthenticatedRequest) { return this.webinars.end(id, r.identity!.userId); }
    @Post(':id/cancel')
    cancel(
    @Param('id')
    id: string, 
    @Req()
    r: AuthenticatedRequest) { return this.webinars.cancel(id, r.identity!.userId); }
    @Get(':id/presence')
    @Header('Cache-Control', 'private, no-store')
    presence(
    @Param('id')
    id: string, 
    @Req()
    r: AuthenticatedRequest) { return this.webinars.presence(id, r.identity!.userId); }
    @Get(':id/registrations')
    @Header('Cache-Control', 'private, no-store')
    registrations(
    @Param('id')
    id: string, 
    @Req()
    r: AuthenticatedRequest, 
    @Query('cursor')
    cursor?: string) { return this.webinars.registrations(id, r.identity!.userId, cursor); }
    @Get(':id/registrations/export')
    @Header('Cache-Control', 'private, no-store')
    export(
    @Param('id')
    id: string, 
    @Req()
    r: AuthenticatedRequest) { return this.webinars.export(id, r.identity!.userId); }
    @Get(':id/attendance/export')
    @Header('Cache-Control', 'private, no-store')
    attendanceExport(@Param('id') id: string, @Req() r: AuthenticatedRequest) {
        return this.webinars.attendanceExport(id, r.identity!.userId);
    }
    @Delete(':id/registrations/:registrationId')
    removeData(
    @Param('id')
    id: string, 
    @Param('registrationId')
    registrationId: string, 
    @Req()
    r: AuthenticatedRequest) { return this.webinars.remove(id, r.identity!.userId, registrationId, true); }
    @Post(':id/remove')
    remove(
    @Param('id')
    id: string, 
    @Req()
    r: AuthenticatedRequest, 
    @Body()
    body: unknown) { return this.webinars.remove(id, r.identity!.userId, String(fields(body, ['registrationId']).registrationId || '')); }
    @Get(':id/recording')
    @Header('Cache-Control', 'private, no-store')
    recording(
    @Param('id')
    id: string, 
    @Req()
    r: AuthenticatedRequest) { return this.webinars.recording(id, r.identity!.userId); }
    @Post(':id/recording/start')
    recordStart(
    @Param('id')
    id: string, 
    @Req()
    r: AuthenticatedRequest) { return this.webinars.recording(id, r.identity!.userId, 'start'); }
    @Post(':id/recording/stop')
    recordStop(
    @Param('id')
    id: string, 
    @Req()
    r: AuthenticatedRequest) { return this.webinars.recording(id, r.identity!.userId, 'stop'); }
    @Post(':id/recording/notice')
    notice(
    @Param('id')
    id: string, 
    @Req()
    r: AuthenticatedRequest) { return this.webinars.recording(id, r.identity!.userId, 'notice'); }
    @Post(':id/recap/publish')
    publish(
    @Param('id')
    id: string, 
    @Req()
    r: AuthenticatedRequest) { return this.webinars.publish(id, r.identity!.userId, true); }
    @Post(':id/recap/unpublish')
    unpublish(
    @Param('id')
    id: string, 
    @Req()
    r: AuthenticatedRequest) { return this.webinars.publish(id, r.identity!.userId, false); }
}
@Public()
@Controller('public/webinars')
@UseFilters(WebinarErrorFilter)
export class PublicWebinarsController {
    constructor(private readonly webinars: WebinarsService) { }
    private async readLimit(ip?: string) { if (!await this.webinars.rate('read:' + (ip || 'unknown'), 5000, 60))
        throw new HttpException('Please wait before refreshing again.', 429); }
    @Get(':slug')
    @Header('Cache-Control', 'no-store')
    async detail(
    @Param('slug')
    slug: string, 
    @Req()
    r: {
        ip?: string;
    }) { await this.readLimit(r.ip); return this.webinars.detail(slug); }
    @Get(':slug/status')
    @Header('Cache-Control', 'no-store')
    async status(
    @Param('slug')
    slug: string, 
    @Req()
    r: {
        ip?: string;
    }) { await this.readLimit(r.ip); return this.webinars.status(slug); }
    @Post(':slug/register')
    @HttpCode(200)
    register(
    @Param('slug')
    slug: string, 
    @Body()
    body: unknown, 
    @Req()
    r: {
        ip?: string;
    }) { return this.webinars.register(slug, body, r.ip || 'unknown'); }
    @Post(':slug/join')
    @HttpCode(200)
    @Header('Cache-Control', 'no-store')
    join(
    @Param('slug')
    slug: string, 
    @Body()
    body: unknown) { return this.webinars.join(slug, body); }
    @Get(':slug/recap')
    @Header('Cache-Control', 'no-store')
    async recap(
    @Param('slug')
    slug: string, 
    @Req()
    r: {
        ip?: string;
    }) { await this.readLimit(r.ip); return this.webinars.recap(slug); }
}
@Public()
@Controller('webhooks/resend')
@UseFilters(WebinarErrorFilter)
export class WebinarEmailWebhookController {
    constructor(private readonly email: WebinarEmailService) { }
    @Post()
    @HttpCode(200)
    webhook(
    @Req()
    r: {
        rawBody?: Buffer;
        headers: Record<string, string | undefined>;
    }) { return this.email.webhook(r.rawBody, r.headers); }
}
