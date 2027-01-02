import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { AccessToken, DataPacket_Kind, RoomServiceClient, TrackSource } from 'livekit-server-sdk';
import type { Webinar } from './webinar-core';
@Injectable()
export class WebinarRoomService {
    private config() { const { LIVEKIT_URL: url, LIVEKIT_API_KEY: key, LIVEKIT_API_SECRET: secret } = process.env; if (!url || !key || !secret)
        throw new ServiceUnavailableException('The broadcast service is unavailable.'); const u = new URL(url); u.protocol = ['ws:', 'http:'].includes(u.protocol) ? 'http:' : 'https:'; return { url: url.replace(/^http/, 'ws'), http: u.origin, key, secret }; }
    private client() { const c = this.config(); return new RoomServiceClient(c.http, c.key, c.secret, { requestTimeout: 8 }); }
    async engagementChanged(name: string) {
        const c = this.config();
        await new RoomServiceClient(c.http, c.key, c.secret, { requestTimeout: 2 }).sendData(
            name, new TextEncoder().encode('refresh'), DataPacket_Kind.RELIABLE,
            { topic: 'meetivox-webinar-engagement-v1' },
        );
    }
    async exists(name: string) { return !!(await this.client().listRooms([name])).length; }
    async ensure(w: Webinar, name: string) { const c = this.client(); if (!(await c.listRooms([name])).length)
        await c.createRoom({ name, maxParticipants: w.maxAttendees + 1, emptyTimeout: 2700, departureTimeout: 2700, metadata: JSON.stringify({ webinar: true, recordingEnabled: w.recordingEnabled, recordingNotice: true, hostAbsent: false }) }); }
    async token(name: string, identity: string, host: boolean, displayName?: string | null) { const c = this.config(), t = new AccessToken(c.key, c.secret, { identity, name: host ? displayName?.trim() || 'Host' : '', ttl: 120 }); t.addGrant({ room: name, roomJoin: true, canSubscribe: true, canPublish: host, canPublishData: host, hidden: !host, ...(host ? { canPublishSources: [TrackSource.CAMERA, TrackSource.MICROPHONE, TrackSource.SCREEN_SHARE, TrackSource.SCREEN_SHARE_AUDIO] } : { canPublishSources: [] }) }); return { token: await t.toJwt(), serverUrl: c.url }; }
    async participants(name: string) { if (!await this.exists(name))
        return []; return this.client().listParticipants(name); }
    async remove(name: string, identity: string) { try {
        await this.client().removeParticipant(name, identity, { revokeTokenTs: BigInt(Math.floor(Date.now() / 1000) + 1) });
    }
    catch (e) {
        if ((e as {
            code?: string;
        })?.code !== 'not_found')
            throw new ServiceUnavailableException('Removal could not be confirmed. Retry to disconnect the attendee.');
    } }
    async close(name: string, identities: string[]) { if (!await this.exists(name))
        return; for (const identity of identities)
        await this.remove(name, identity); try {
        await this.client().deleteRoom(name);
    }
    catch (e) {
        if ((e as {
            code?: string;
        })?.code !== 'not_found')
            throw e;
    } }
    async metadata(name: string, patch: Record<string, unknown>) { const c = this.client(), rooms = await c.listRooms([name]); if (!rooms.length)
        return; let previous = {}; try {
        previous = JSON.parse(rooms[0].metadata || '{}');
    }
    catch { } await c.updateRoomMetadata(name, JSON.stringify({ ...previous, ...patch })); }
}
