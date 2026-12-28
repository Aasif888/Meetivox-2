import { Controller, Get } from '@nestjs/common';
import { Public } from '../auth/public.decorator';

@Controller('health')
export class HealthController {
  @Get()
  @Public()
  getHealth() {
    // Liveness only: this does not assert database or provider readiness.
    return { status: 'ok', service: 'meetivox-api' };
  }
}
