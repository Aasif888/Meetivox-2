import { BadRequestException, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { createHmac, randomInt, timingSafeEqual, createHash } from 'node:crypto';
export const statusSql = `CASE WHEN w."cancelledAt" IS NOT NULL THEN 'CANCELLED' WHEN w."endedAt" IS NOT NULL THEN 'ENDED' WHEN w."startedAt" IS NOT NULL THEN 'LIVE' WHEN w."scheduledAt"+interval '30 minutes'<now() THEN 'MISSED' ELSE 'SCHEDULED' END`;
export interface Webinar {
    id: string;
    ownerId: string;
    meetingId: string;
    slug: string;
    title: string;
    description: string | null;
    hostName: string | null;
    scheduledAt: Date;
    timezone: string;
    durationMinutes: number;
    maxAttendees: number;
    recordingEnabled: boolean;
    speakers: {
        name: string;
        bio?: string;
    }[] | null;
    startedAt: Date | null;
    endedAt: Date | null;
    endingAt: Date | null;
    cancelledAt: Date | null;
    roomEmptySince: Date | null;
    hostAbsentSince: Date | null;
    recordingStartedAt: Date | null;
    registeredCount: number;
    attendedCount: number;
    peakAttendees: number;
    recapPublished: boolean;
    recapRecordingId: string | null;
    status: string;
}
export interface Registration {
    id: string;
    webinarId: string;
    email: string;
    emailNormalized: string;
    displayName: string | null;
    status: string;
    tokenVersion: number;
    emailBouncedAt: Date | null;
    firstJoinedAt: Date | null;
}
export const enabled = () => process.env.WEBINARS_ENABLED === 'true';
export function newActivity() { if (!enabled())
    throw new ServiceUnavailableException('New webinars and registrations are temporarily unavailable.'); }
export function slug() { const chars = 'abcdefghijklmnopqrstuvwxyz0123456789'; return 'webinar-' + Array.from({ length: 8 }, () => chars[randomInt(chars.length)]).join(''); }
export function fields(value: unknown, allowed: string[]): Record<string, unknown> { if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(k => !allowed.includes(k)))
    throw new BadRequestException('Invalid request fields.'); return value as Record<string, unknown>; }
export function text(value: unknown, max: number, required = false) { if (value === undefined && !required)
    return undefined; if (typeof value !== 'string' || value.trim().length > max || (required && !value.trim()))
    throw new BadRequestException('Check the text fields and their lengths.'); return value.trim(); }
export function validateDetails(value: unknown, partial = false) {
    const v = fields(value, ['title', 'description', 'hostName', 'scheduledAt', 'timezone', 'durationMinutes', 'maxAttendees', 'recordingEnabled', 'speakers', 'creationKey']);
    const out: Record<string, unknown> = {};
    for (const [k, max] of [['title', 120], ['description', 5000], ['hostName', 120]] as const) {
        const t = text(v[k], max, !partial && k === 'title');
        if (t !== undefined)
            out[k] = t;
    }
    if (!partial || v.scheduledAt !== undefined) {
        const date = new Date(String(v.scheduledAt));
        if (!Number.isFinite(date.getTime()) || date.getTime() < Date.now() - 60000 || date.getTime() > Date.now() + 366 * 86400000)
            throw new BadRequestException('Choose a future date within one year.');
        out.scheduledAt = date;
    }
    if (!partial || v.timezone !== undefined) {
        const zone = text(v.timezone, 100, true)!;
        try {
            new Intl.DateTimeFormat('en', { timeZone: zone });
        }
        catch {
            throw new BadRequestException('Choose a valid timezone.');
        }
        out.timezone = zone;
    }
    for (const [key, min, max, def] of [['durationMinutes', 15, 480, 60], ['maxAttendees', 1, 100, 100]] as const) {
        const n = v[key] ?? (!partial ? def : undefined);
        if (n !== undefined) {
            if (typeof n !== 'number' || !Number.isInteger(n) || n < min || n > max)
                throw new BadRequestException(`Invalid ${key}.`);
            out[key] = n;
        }
    }
    if (v.recordingEnabled !== undefined) {
        if (typeof v.recordingEnabled !== 'boolean')
            throw new BadRequestException('Invalid recording setting.');
        out.recordingEnabled = v.recordingEnabled;
    }
    else if (!partial)
        out.recordingEnabled = false;
    if (v.speakers !== undefined) {
        if (!Array.isArray(v.speakers) || v.speakers.length > 12)
            throw new BadRequestException('Use at most 12 speaker descriptions.');
        out.speakers = v.speakers.map(s => { const p = fields(s, ['name', 'bio']); return { name: text(p.name, 120, true), bio: text(p.bio, 500) || '' }; });
    }
    return out;
}
export function publicDetails(w: Webinar) { return { calendarUid: `${w.id}@meetivox`, slug: w.slug, title: w.title, description: w.description, hostName: w.hostName, speakers: w.speakers || [], scheduledAt: w.scheduledAt, timezone: w.timezone, durationMinutes: w.durationMinutes, status: w.status, recordingEnabled: w.recordingEnabled, hostDisconnected: !!w.hostAbsentSince && Date.now() - w.hostAbsentSince.getTime() >= 600000, recapPublished: w.recapPublished }; }
function keys(): Record<string, string> { try {
    const parsed = JSON.parse(process.env.WEBINAR_TOKEN_KEYS || '{}');
    if (!parsed || Array.isArray(parsed) || typeof parsed !== 'object')
        throw Error();
    return parsed;
}
catch {
    throw new ServiceUnavailableException('Webinar access is not configured.');
} }
export function accessConfigured() { try {
    const key = keys()[process.env.WEBINAR_TOKEN_KEY_ID || 'v1'];
    return typeof key === 'string' && Buffer.byteLength(key) >= 32;
}
catch {
    return false;
} }
export function accessToken(w: Pick<Webinar, 'id'>, r: Pick<Registration, 'id' | 'tokenVersion'>) { const kid = process.env.WEBINAR_TOKEN_KEY_ID || 'v1', key = keys()[kid]; if (!/^[\w-]{1,32}$/.test(kid) || typeof key !== 'string' || Buffer.byteLength(key) < 32)
    throw new ServiceUnavailableException('Webinar access is not configured.'); return `${kid}.${r.id}.${r.tokenVersion}.${createHmac('sha256', key).update(`${w.id}:${r.id}:${r.tokenVersion}`).digest('base64url')}`; }
export function tokenRegistration(token: unknown) { if (typeof token !== 'string' || token.length > 256 || !/^[-\w]{1,32}\.[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.[1-9]\d{0,9}\.[\w-]{43}$/.test(token))
    throw new UnauthorizedException('This access link is invalid or expired.'); return token.split('.')[1]; }
export function verifyAccess(token: string, w: Webinar, r: Registration, now = Date.now()) {
    tokenRegistration(token);
    const [kid, id, version, signature] = token.split('.'), key = keys()[kid];
    const expected = createHmac('sha256', typeof key === 'string' ? key : 'invalid-key').update(`${w.id}:${id}:${version}`).digest();
    const supplied = Buffer.from(signature, 'base64url');
    if (typeof key !== 'string' || key.length < 32 || supplied.length !== expected.length || !timingSafeEqual(supplied, expected) || id !== r.id || Number(version) !== r.tokenVersion || r.webinarId !== w.id || r.status !== 'REGISTERED' || !!r.emailBouncedAt || !!w.cancelledAt || now > w.scheduledAt.getTime() + w.durationMinutes * 60000 + 86400000)
        throw new UnauthorizedException('This access link is invalid, expired, or revoked.');
}
export const hashed = (v: string) => createHash('sha256').update(v).digest('hex');
export const registrationReply = { ok: true, message: 'If registration is available, an access email will be sent.' };
export function csvCell(v: unknown) { let s = String(v ?? ''); if (/^(?:[=+@\-\t\r\n]|\s+[=+@\-])/.test(s))
    s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; }
