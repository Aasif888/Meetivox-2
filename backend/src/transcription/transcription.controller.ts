import { Body, Controller, Get, Header, HttpCode, Param, Post, Req, UseFilters } from '@nestjs/common';
import { AuthenticatedRequest } from '../auth/clerk-auth.guard';
import { RecordingErrorFilter } from '../recordings/recordings.controller';
import { TranscriptionService } from './transcription.service';

@Controller('recordings/:id/transcript')
@UseFilters(RecordingErrorFilter)
export class TranscriptionController {
  constructor(private readonly transcription: TranscriptionService) {}
  @Get()
  @Header('Cache-Control', 'private, no-store')
  get(@Param('id') id: string, @Req() req: AuthenticatedRequest) { return this.transcription.get(id, req.identity!.userId); }
  @Post()
  @HttpCode(202)
  @Header('Cache-Control', 'private, no-store')
  request(@Param('id') id: string, @Req() req: AuthenticatedRequest, @Body() body: unknown) { return this.transcription.request(id, req.identity!.userId, body); }
  @Post('speakers')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  nameSpeaker(@Param('id') id: string, @Req() req: AuthenticatedRequest, @Body() body: unknown) { return this.transcription.nameSpeaker(id, req.identity!.userId, body); }
}
