import { Injectable, UnauthorizedException, BadRequestException } from '@nestjs/common';
import { createClerkClient } from '@clerk/backend';
import { createHash, randomBytes, scrypt as derive, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { ClerkTokenService } from '../auth/clerk-token.service';
import { RecordingDatabase } from '../recordings/recording-database.service';
import { Principal } from './meeting-types';
const scrypt = promisify(derive);
export const digest = (value: string) => createHash('sha256').update(value).digest('hex');
export function displayName(value: unknown) {
  if (typeof value !== 'string') throw new BadRequestException('Enter your name.');
  const name = value.trim().replace(/\s+/g, ' ');
  if (name.length < 2 || name.length > 60 || /[\p{Cc}\p{Cf}]/u.test(name)) throw new BadRequestException('Use 2–60 characters for your name.');
  return name;
}
export async function hashPasscode(value: string) {
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${(await scrypt(value, salt, 32) as Buffer).toString('hex')}`;
}
export async function checkPasscode(value: unknown, stored: string | null) {
  if (!stored) return true;
  if (typeof value !== 'string' || value.length > 64) return false;
  const [salt, key] = stored.split(':');
  const actual = await scrypt(value, salt, 32) as Buffer;
  const expected = Buffer.from(key, 'hex');
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
@Injectable()
export class MeetingAuthService {
  constructor(private readonly tokens: ClerkTokenService, private readonly db: RecordingDatabase) {}
  async resolve(headers: { authorization?: string; 'x-meeting-guest'?: string }, meetingId?: string): Promise<Principal | null> {
    if (headers.authorization) {
      const match = /^Bearer ([^\s,]+)$/i.exec(headers.authorization);
      if (!match) throw new UnauthorizedException('Please sign in again.');
      const verified = await this.tokens.verify(match[1]);
      return { id: verified.userId, name: null, guest: false };
    }
    const secret = headers['x-meeting-guest'];
    if (!secret || !meetingId) return null;
    if (!/^[A-Za-z0-9_-]{43}$/.test(secret)) return null;
    const [guest] = await this.db.query<{ id: string; displayName: string }>(`SELECT id,"displayName" FROM "MeetingGuest" WHERE "meetingId"=$1 AND "tokenHash"=$2 AND "expiresAt">now()`, [meetingId, digest(secret)]);
    return guest ? { id: `guest:${guest.id}`, name: guest.displayName, guest: true } : null;
  }
  async name(principal: Principal) {
    if (principal.guest) return principal.name!;
    // Names come from Clerk, never a requested host name or client role.
    const user = await createClerkClient({ secretKey: process.env.CLERK_SECRET_KEY }).users.getUser(principal.id);
    return [user.firstName, user.lastName].filter(Boolean).join(' ').trim().slice(0, 60) || user.username?.slice(0, 60) || 'Participant';
  }
}
