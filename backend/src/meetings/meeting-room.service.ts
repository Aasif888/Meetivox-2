import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { AccessToken, RoomServiceClient, TrackSource } from 'livekit-server-sdk';
import { Meeting, Principal } from './meeting-types';
@Injectable()
export class MeetingRoomService {
  private configuration() {
    const { LIVEKIT_URL: endpoint, LIVEKIT_API_KEY: key, LIVEKIT_API_SECRET: secret } = process.env;
    if (!endpoint || !key || !secret) throw new ServiceUnavailableException('The call service is not available. Please try again later.');
    const url = new URL(endpoint);
    if (!['wss:', 'ws:', 'https:', 'http:'].includes(url.protocol)) throw new ServiceUnavailableException('The call service is not available.');
    const websocket = url.protocol === 'https:' ? endpoint.replace(/^https:/, 'wss:') : url.protocol === 'http:' ? endpoint.replace(/^http:/, 'ws:') : endpoint;
    url.protocol = ['ws:', 'http:'].includes(url.protocol) ? 'http:' : 'https:';
    return { websocket, key, secret, http: url.origin };
  }
  private client() {
    const config = this.configuration();
    return new RoomServiceClient(config.http, config.key, config.secret, { requestTimeout: 8 });
  }
  async ensure(meeting: Meeting) {
    const client = this.client();
    if (!(await client.listRooms([meeting.roomName])).length) {
      await client.createRoom({ name: meeting.roomName, maxParticipants: meeting.maxParticipants, emptyTimeout: 300, departureTimeout: 300 });
    }
  }
  async participants(roomName: string) { return this.client().listParticipants(roomName); }
  async mute(roomName: string, identity: string, trackSid: string) { return this.client().mutePublishedTrack(roomName, identity, trackSid, true); }
  async token(meeting: Meeting, principal: Principal) {
    const config = this.configuration();
    const token = new AccessToken(config.key, config.secret, { identity: principal.id, name: principal.name!, ttl: '60s' });
    token.addGrant({ roomJoin: true, room: meeting.roomName, canPublish: true, canSubscribe: true, canPublishData: false,
      canPublishSources: [TrackSource.CAMERA, TrackSource.MICROPHONE, TrackSource.SCREEN_SHARE, TrackSource.SCREEN_SHARE_AUDIO] });
    return { token: await token.toJwt(), serverUrl: config.websocket };
  }
  async remove(roomName: string, identity: string) {
    await this.client().removeParticipant(roomName, identity, { revokeTokenTs: BigInt(Math.floor(Date.now() / 1000) + 1) });
  }
  async setMetadata(roomName: string, metadata: Record<string, unknown>) {
    await this.client().updateRoomMetadata(roomName, JSON.stringify(metadata));
  }
  async end(roomName: string, identities: string[]) {
    const client = this.client();
    const rooms = await client.listRooms([roomName]);
    if (!rooms.length) return;
    // Revoke tokens, including seats reserved but not connected yet, before
    // deleting the room. Strict token revocation requires LiveKit Cloud.
    for (const id of identities) await this.remove(roomName, id);
    await client.deleteRoom(roomName);
  }
}
