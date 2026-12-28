import { Injectable, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { createClerkClient } from '@clerk/backend';

export type VerifiedIdentity = { userId: string; sessionId: string };

const verificationServiceFailures = new Set([
  'secret-key-invalid', 'jwk-local-missing', 'jwk-remote-failed-to-load',
  'jwk-remote-invalid', 'jwk-remote-missing', 'jwk-failed-to-resolve',
]);

@Injectable()
export class ClerkTokenService {
  async verify(token: string): Promise<VerifiedIdentity> {
    const secretKey = process.env.CLERK_SECRET_KEY;
    const jwtKey = process.env.CLERK_JWT_KEY?.replace(/\\n/g, '\n');
    const publishableKey = process.env.CLERK_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;
    if (!publishableKey || !secretKey) {
      throw new ServiceUnavailableException('Authentication is not configured.');
    }
    try {
      const origin = new URL(process.env.FRONTEND_ORIGIN || 'http://localhost:3000').origin;
      const client = createClerkClient({ secretKey, publishableKey });
      // Only accept explicit browser session bearer tokens, never cookies or
      // machine tokens. The SDK checks the signature, expiry and allowed origin.
      const result = await client.authenticateRequest(new Request('http://localhost/api/me', {
        headers: { Authorization: `Bearer ${token}` },
      }), { acceptsToken: 'session_token', authorizedParties: [origin], jwtKey });
      if (!result.isAuthenticated) {
        if (verificationServiceFailures.has(result.reason)) {
          throw new ServiceUnavailableException('Session verification service is unavailable.');
        }
        throw new UnauthorizedException('Invalid or expired session.');
      }
      const identity = result.toAuth();
      if (!identity?.userId || !identity.sessionId) throw new UnauthorizedException('Invalid or expired session.');
      return { userId: identity.userId, sessionId: identity.sessionId };
    } catch (cause) {
      // Never echo tokens, provider responses or credentials to clients/logs.
      if (cause instanceof UnauthorizedException || cause instanceof ServiceUnavailableException) throw cause;
      throw new ServiceUnavailableException('Session verification service is unavailable.');
    }
  }
}
