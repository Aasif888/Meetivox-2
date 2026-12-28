import { ArgumentsHost, Catch, ExceptionFilter, HttpException } from '@nestjs/common';
@Catch()
export class MeetingErrorFilter implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost) {
    const status = error instanceof HttpException ? error.getStatus() : 503;
    const message = status >= 500 ? 'Meeting services are temporarily unavailable. Please try again shortly.' : error instanceof HttpException ? error.message : 'The meeting request failed.';
    host.switchToHttp().getResponse().setHeader('Cache-Control', 'private, no-store');
    host.switchToHttp().getResponse().status(status).json({ message });
  }
}
