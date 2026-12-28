import { Controller, Get, Header, Req } from '@nestjs/common';
import type { AuthenticatedRequest } from './clerk-auth.guard';

@Controller('me')
export class MeController {
  @Get()
  @Header('Cache-Control', 'no-store')
  getMe(@Req() request: AuthenticatedRequest) {
    // Clerk IDs stay separate from the untouched future database schema.
    return { userId: request.identity!.userId };
  }
}
