import { Injectable, Logger, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { createHmac, createHash, timingSafeEqual, randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { RecordingDatabase } from '../recordings/recording-database.service';
import { accessConfigured, accessToken, enabled, Webinar, Registration } from './webinar-core';
export function escapeHtml(s: string) { return s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!)); }
export function senderMatchesDomain(sender: string | undefined, domain: unknown) {
    if (typeof domain !== 'string' || !sender || /[\r\n]/.test(sender)) return false;
    const address = sender.trim().match(/^(?:[^<>]+<)?([^<>\s]+@[^<>\s]+)>?$/)?.[1];
    return !!address && address.slice(address.lastIndexOf('@') + 1).toLowerCase() === domain.toLowerCase();
}
export function webinarCalendar(w: Webinar, cancelled = false) {
    const date = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
    const escape = (s: string) => s.replace(/\\/g, '\\\\').replace(/\r\n|\r|\n/g, '\\n').replace(/[,;]/g, '\\$&');
    return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Meetivox//Webinars//EN', 'METHOD:PUBLISH', 'BEGIN:VEVENT', `UID:${w.id}@meetivox`, `DTSTAMP:${date(new Date())}`, `DTSTART:${date(w.scheduledAt)}`, `DTEND:${date(new Date(w.scheduledAt.getTime() + w.durationMinutes * 60000))}`, `SUMMARY:${escape(w.title)}`, `DESCRIPTION:${escape('Use the private access link in your email. ' + (w.description || ''))}`, `STATUS:${cancelled ? 'CANCELLED' : 'CONFIRMED'}`, 'END:VEVENT', 'END:VCALENDAR', ''].map(line => {
        let output = '', bytes = 0;
        for (const character of line) {
            const size = Buffer.byteLength(character, 'utf8');
            if (bytes + size > 75) { output += '\r\n '; bytes = 1; }
            output += character; bytes += size;
        }
        return output;
    }).join('\r\n');
}
export function verifyResend(raw: Buffer | undefined, headers: Record<string, string | undefined>, secret = process.env.RESEND_WEBHOOK_SECRET) {
    const id = headers['svix-id'], ts = headers['svix-timestamp'], signatures = headers['svix-signature'];
    if (!raw || !secret || !id || !ts || !/^\d+$/.test(ts) || Math.abs(Date.now() / 1000 - Number(ts)) > 300 || !signatures)
        throw new UnauthorizedException('Invalid email webhook signature.');
    const key = Buffer.from(secret.replace(/^whsec_/, ''), 'base64');
    if (key.length < 16)
        throw new UnauthorizedException('Invalid email webhook signature.');
    const expected = createHmac('sha256', key).update(`${id}.${ts}.`).update(raw).digest();
    if (!signatures.split(' ').some(part => { const [version, value] = part.split(','); if (version !== 'v1' || !value)
        return false; const b = Buffer.from(value, 'base64'); return b.length === expected.length && timingSafeEqual(b, expected); }))
        throw new UnauthorizedException('Invalid email webhook signature.');
    try {
        return JSON.parse(raw.toString('utf8')) as {
            type: string;
            data: {
                email_id?: string;
            };
        };
    }
    catch {
        throw new UnauthorizedException('Invalid email webhook.');
    }
}
@Injectable()
export class WebinarEmailService {
    private readonly logger = new Logger(WebinarEmailService.name);
    private healthUntil = 0;
    private health = false;
    private healthReason: string | null = 'Email readiness has not been checked.';
    constructor(private readonly db: RecordingDatabase) { }
    get configured() { return !!(process.env.RESEND_API_KEY && process.env.RESEND_FROM_EMAIL && process.env.RESEND_DOMAIN_ID && process.env.RESEND_WEBHOOK_SECRET && process.env.WEBINAR_PUBLIC_ORIGIN && accessConfigured()); }
    async setup() {
        const required = ['RESEND_API_KEY','RESEND_FROM_EMAIL','RESEND_DOMAIN_ID','RESEND_WEBHOOK_SECRET','WEBINAR_PUBLIC_ORIGIN'];
        const missing = required.filter(name => !process.env[name]?.trim());
        return { enabled: enabled(), missing, accessKeysConfigured: accessConfigured(), emailAvailable: await this.available(), reason: missing.length ? 'Complete the missing backend settings.' : !accessConfigured() ? 'Configure webinar access-link keys.' : this.healthReason };
    }
    async available() {
        if (!this.configured)
            return false;
        if (this.healthUntil > Date.now())
            return this.health;
        this.health = false;
        try {
            const res = await fetch(`https://api.resend.com/domains/${encodeURIComponent(process.env.RESEND_DOMAIN_ID!.trim())}`, { headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY!.trim()}` }, signal: AbortSignal.timeout(5000), redirect: 'error' });
            if (!res.ok) {
                // Resend also returns 401 for a valid Sending access key on domain GET.
                // Classify only the documented error name; never expose provider messages.
                const failure = await res.json().catch(() => null) as { name?: unknown } | null;
                this.healthReason = res.status === 401 && failure?.name === 'restricted_api_key'
                    ? 'The Resend key has Sending access only. Meetivox also checks domain readiness; configure a backend-only Full access key from the same account.'
                    : res.status === 401 ? 'Resend rejected the key or its domain-read access (401). Check the key validity, permission and account in Resend.'
                    : res.status === 403 ? 'The Resend key cannot read this domain (403). Check its domain-read permission and account access.'
                    : res.status === 404 ? 'The Resend domain was not found (404). Check RESEND_DOMAIN_ID in the same account as the API key.'
                    : res.status === 429 ? 'Resend is rate limited. Wait before checking again.' : 'Resend domain verification is temporarily unavailable.';
            } else {
              const domain = await res.json() as {
                status?: string;
                name?: string;
                capabilities?: { sending?: string };
              };
              const [recent] = await this.db.query<{
                failures: number;
              }>(`SELECT count(*)::int AS failures FROM "WebinarEmailOutbox" WHERE "createdAt">now()-interval '10 minutes' AND attempts>=3`);
              let validOrigin = false;
              try {
                const origin = new URL(process.env.WEBINAR_PUBLIC_ORIGIN!);
                validOrigin = (origin.protocol === 'https:' || origin.protocol === 'http:' && origin.hostname === 'localhost') && !origin.username && !origin.password && origin.pathname === '/' && !origin.search && !origin.hash;
              } catch { /* Report the specific configuration issue below. */ }
              this.healthReason = domain.status !== 'verified' ? 'Verify the sending domain DNS records in Resend.'
                : domain.capabilities?.sending === 'disabled' ? 'Sending is disabled for this Resend domain.'
                : !senderMatchesDomain(process.env.RESEND_FROM_EMAIL, domain.name) ? 'RESEND_FROM_EMAIL must use the domain identified by RESEND_DOMAIN_ID.'
                : !validOrigin ? 'WEBINAR_PUBLIC_ORIGIN must be a public HTTPS frontend origin, or http://localhost for local testing.'
                : recent.failures >= 5 ? 'Recent email deliveries repeatedly failed. Resolve those failures before accepting registrations.' : null;
              this.health = this.healthReason === null;
            }
        }
        catch {
            this.health = false;
            this.healthReason = 'Email readiness could not be checked. Verify network and database connectivity, then retry.';
        }
        this.healthUntil = Date.now() + 60000;
        if (!this.health)
            this.logger.warn(JSON.stringify({ event: 'webinar.email.unavailable', outcome: 'registration_disabled' }));
        return this.health;
    }
    async queue(client: PoolClient, registrationId: string, kind = 'ACCESS') {
        if (kind === 'ACCESS') {
            const { rows } = await client.query<{
                recent: boolean;
                daily: number;
            }>(`SELECT COALESCE(bool_or("createdAt">now()-interval '2 minutes'),false) AS recent,count(*)::int AS daily FROM "WebinarEmailOutbox" WHERE "registrationId"=$1 AND kind='ACCESS' AND status<>'SUPPRESSED' AND "createdAt">now()-interval '1 day'`, [registrationId]);
            const suppressed = rows[0].recent || rows[0].daily >= 5;
            await client.query(`INSERT INTO "WebinarEmailOutbox" (id,"registrationId",kind,status) VALUES($1,$2,'ACCESS',$3::"EmailStatus")`, [randomUUID(), registrationId, suppressed ? 'SUPPRESSED' : 'QUEUED']);
            return;
        }
        await client.query(`INSERT INTO "WebinarEmailOutbox" (id,"registrationId",kind) VALUES($1,$2,$3::"EmailKind")`, [randomUUID(), registrationId, kind]);
    }
    async tick() {
        if (!this.configured)
            return;
        for (let i = 0; i < 10; i++) {
            const row = await this.db.transaction(async (c) => { const { rows } = await c.query<{
                id: string;
                registrationId: string;
                kind: string;
                attempts: number;
            }>(`SELECT * FROM "WebinarEmailOutbox" WHERE status='QUEUED' AND "nextAttemptAt"<=now() AND ($1 OR kind='CANCELLED') ORDER BY "nextAttemptAt" FOR UPDATE SKIP LOCKED LIMIT 1`, [enabled()]); if (!rows[0])
                return null; await c.query(`UPDATE "WebinarEmailOutbox" SET attempts=attempts+1,"nextAttemptAt"=now()+interval '2 minutes' WHERE id=$1`, [rows[0].id]); return rows[0]; });
            if (!row)
                break;
            const [r] = await this.db.query<Registration>(`SELECT * FROM "WebinarRegistration" WHERE id=$1`, [row.registrationId]);
            const [w] = await this.db.query<Webinar>(`SELECT * FROM "Webinar" WHERE id=$1`, [r?.webinarId]);
            if (!r || !w || !r.email || r.emailBouncedAt || (row.kind !== 'CANCELLED' && (r.status === 'CANCELLED' || w.cancelledAt || w.endedAt))) {
                await this.db.query(`UPDATE "WebinarEmailOutbox" SET status='SUPPRESSED' WHERE id=$1`, [row.id]);
                continue;
            }
            try {
                const origin = new URL(process.env.WEBINAR_PUBLIC_ORIGIN!);
                if (origin.protocol !== 'https:' && origin.hostname !== 'localhost')
                    throw Error('origin');
                const link = `${origin.origin}/webinar/${w.slug}/join#tk=${accessToken(w, r)}`;
                const title = escapeHtml(w.title), when = escapeHtml(new Intl.DateTimeFormat('en', { dateStyle: 'full', timeStyle: 'short', timeZone: w.timezone }).format(w.scheduledAt) + ' (' + w.timezone + ')');
                const subject = row.kind === 'CANCELLED' ? 'Webinar cancelled' : row.kind === 'RESCHEDULED' ? 'Webinar rescheduled' : row.kind === 'REMINDER' ? 'Your webinar starts soon' : 'Your webinar access';
                const html = `<h1>${title}</h1><p>${row.kind === 'CANCELLED' ? 'This webinar has been cancelled.' : `Hello ${escapeHtml(r.displayName || 'there')}. Your webinar is scheduled for ${when}.`}</p>${row.kind === 'CANCELLED' ? '' : `<p><a href="${escapeHtml(link)}">Open your webinar</a></p><p>Keep this link private. Forwarding it shares your access; a second connection replaces the first.</p>`}<p>Registration details are anonymized after 90 days and deleted 120 days later.</p>`;
                const payload = JSON.stringify({ from: process.env.RESEND_FROM_EMAIL, to: [r.email], subject: `${subject}: ${w.title}`, html, attachments: [{ filename: 'webinar.ics', content: Buffer.from(webinarCalendar(w, row.kind === 'CANCELLED')).toString('base64') }] });
                // Retries of the same delivery are idempotent. A reschedule or key
                // rotation changes the payload, so it must not reuse a provider key
                // associated with old content. No access link is stored in the DB.
                const deliveryKey = row.id + ':' + createHash('sha256').update(payload).digest('hex').slice(0, 32);
                const response = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json', 'Idempotency-Key': deliveryKey }, body: payload, signal: AbortSignal.timeout(10000) });
                if (!response.ok)
                    throw Error('provider');
                const result = await response.json() as {
                    id?: string;
                };
                if (!result.id)
                    throw Error('provider');
                await this.db.transaction(async (c) => { await c.query(`UPDATE "WebinarEmailOutbox" SET status='SENT',"providerId"=$2,"sentAt"=now(),"lastError"=NULL WHERE id=$1`, [row.id, result.id]); if (row.kind !== 'CANCELLED') {
                    const updated = await c.query(`UPDATE "WebinarRegistration" SET status='REGISTERED' WHERE id=$1 AND status='PENDING_EMAIL' AND "emailBouncedAt" IS NULL RETURNING id`, [r.id]);
                    if (updated.rows.length)
                        await c.query(`UPDATE "Webinar" SET "registeredCount"="registeredCount"+1 WHERE id=$1`, [w.id]);
                } });
                this.logger.log(JSON.stringify({ event: 'webinar.email.sent', webinarId: w.id, registrationId: r.id, outcome: 'sent' }));
            }
            catch {
                await this.db.query(`UPDATE "WebinarEmailOutbox" SET status=CASE WHEN attempts>=6 THEN 'FAILED'::"EmailStatus" ELSE 'QUEUED'::"EmailStatus" END,"nextAttemptAt"=now()+LEAST(3600,power(2,attempts)*30)*interval '1 second',"lastError"='DELIVERY_FAILED' WHERE id=$1`, [row.id]);
                this.health = false;
                this.healthUntil = Date.now() + 60000;
                this.logger.warn(JSON.stringify({ event: 'webinar.email.failed', webinarId: w.id, registrationId: r.id, outcome: 'retry_or_failed' }));
            }
        }
    }
    async webhook(raw: Buffer | undefined, headers: Record<string, string | undefined>) {
        const event = verifyResend(raw, headers);
        if (!['email.bounced', 'email.complained'].includes(event.type))
            return { received: true };
        if (!event.data?.email_id)
            throw new UnauthorizedException('Invalid email event.');
        await this.db.transaction(async (c) => { const { rows } = await c.query<{
            registrationId: string;
        }>(`SELECT "registrationId" FROM "WebinarEmailOutbox" WHERE "providerId"=$1`, [event.data.email_id]); if (!rows.length)
            throw new ServiceUnavailableException('Email receipt is not available yet.'); for (const r of rows) {
            await c.query(`UPDATE "WebinarRegistration" SET "emailBouncedAt"=COALESCE("emailBouncedAt",now()),"tokenVersion"="tokenVersion"+CASE WHEN "emailBouncedAt" IS NULL THEN 1 ELSE 0 END WHERE id=$1`, [r.registrationId]);
            await c.query(`UPDATE "WebinarEmailOutbox" SET status='SUPPRESSED' WHERE "registrationId"=$1 AND status='QUEUED'`, [r.registrationId]);
        } });
        return { received: true };
    }
}
