import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';

// Log diagnostic codes only. Error messages, SQL, provider bodies, request
// headers and tokens can contain private meeting/account data.
export function meetingFailureDetails(error: unknown) {
  const details: { status: number; code?: string; providerStatus?: number } = {
    status: error instanceof HttpException ? error.getStatus() : 503,
  };
  let current = error;
  for (let depth = 0; depth < 4 && current && typeof current === 'object'; depth++) {
    const item = current as { code?: unknown; status?: unknown; cause?: unknown };
    if (typeof item.code === 'string' && /^(?:[0-9A-Z]{5}|ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|UND_ERR_CONNECT_TIMEOUT)$/.test(item.code)) details.code = item.code;
    if (typeof item.status === 'number' && Number.isInteger(item.status) && item.status >= 400 && item.status <= 599) details.providerStatus = item.status;
    current = item.cause;
  }
  return details;
}

@Catch()
export class MeetingErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger(MeetingErrorFilter.name);
  catch(error: unknown, host: ArgumentsHost) {
    const status = error instanceof HttpException ? error.getStatus() : 503;
    if (status >= 500) this.logger.error(`Meeting request failed: ${JSON.stringify(meetingFailureDetails(error))}`);
    const message = status >= 500 ? 'Meeting services are temporarily unavailable. Please try again shortly.' : error instanceof HttpException ? error.message : 'The meeting request failed.';
    host.switchToHttp().getResponse().setHeader('Cache-Control', 'private, no-store');
    host.switchToHttp().getResponse().status(status).json({ message });
  }
}
