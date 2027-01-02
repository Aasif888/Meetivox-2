import { Body, Controller, Get, Header, HttpCode, HttpException, Param, Post, Req, UseFilters } from '@nestjs/common';
import { Public } from '../auth/public.decorator';
import { AuthenticatedRequest } from '../auth/clerk-auth.guard';
import { fields, tokenRegistration } from './webinar-core';
import { WebinarErrorFilter } from './webinars.controller';
import { WebinarsService } from './webinars.service';
import { WebinarEngagementService } from './webinar-engagement.service';

@Controller('webinars')
@UseFilters(WebinarErrorFilter)
export class WebinarEngagementController {
  constructor(private readonly engagement: WebinarEngagementService, private readonly webinars: WebinarsService) {}
  @Get(':id/engagement')
  @Header('Cache-Control','private, no-store')
  async read(@Param('id') id:string,@Req() r:AuthenticatedRequest) {
    if (!await this.webinars.rate('engagement-read:'+r.identity!.userId,120,60)) throw new HttpException('Please wait before refreshing.',429);
    return this.engagement.request(id,{owner:r.identity!.userId});
  }
  @Post(':id/engagement')
  @HttpCode(200)
  @Header('Cache-Control','private, no-store')
  write(@Param('id') id:string,@Req() r:AuthenticatedRequest,@Body() body:unknown) { return this.engagement.request(id,{owner:r.identity!.userId},body); }
}

@Public()
@Controller('public/webinars')
@UseFilters(WebinarErrorFilter)
export class PublicWebinarEngagementController {
  constructor(private readonly engagement: WebinarEngagementService, private readonly webinars: WebinarsService) {}
  @Post(':slug/engagement')
  @HttpCode(200)
  @Header('Cache-Control','private, no-store')
  async request(@Param('slug') slug:string,@Body() body:unknown,@Req() r:{ip?:string}) {
    const v=fields(body,['token','command']), registration=tokenRegistration(v.token);
    // Allow 100 viewers behind one office/school IP to refresh at most once/second.
    // Each registration still has its own read limit and a separate write limit.
    if (!await this.webinars.rate('engagement-ip:'+(r.ip||'unknown'),7000,60) || !await this.webinars.rate('engagement-read:'+registration,120,60)) throw new HttpException('Please wait before refreshing.',429);
    return this.engagement.request(slug,{token:String(v.token)},v.command);
  }
}
