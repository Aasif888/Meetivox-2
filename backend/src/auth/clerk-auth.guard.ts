import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ClerkTokenService, type VerifiedIdentity } from './clerk-token.service';
import { PUBLIC_ROUTE } from './public.decorator';

export interface AuthenticatedRequest {
  headers: { authorization?: string };
  identity?: VerifiedIdentity;
}

@Injectable()
export class ClerkAuthGuard implements CanActivate {
  constructor(private readonly reflector: Reflector, private readonly tokens: ClerkTokenService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (this.reflector.getAllAndOverride<boolean>(PUBLIC_ROUTE, [context.getHandler(), context.getClass()])) return true;
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const authorization = request.headers.authorization;
    const match = typeof authorization === 'string' && /^Bearer ([^\s,]+)$/i.exec(authorization);
    if (!match) throw new UnauthorizedException('A bearer session token is required.');
    request.identity = await this.tokens.verify(match[1]);
    return true;
  }
}
