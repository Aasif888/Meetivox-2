import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { EgressClient, EncodedFileOutput, EncodedFileType, EncodingOptionsPreset, RoomServiceClient } from 'livekit-server-sdk';
import { B2StorageService } from './b2-storage.service';

export function recordingOptions() {
  const template = process.env.LIVEKIT_RECORDING_TEMPLATE_URL?.trim();
  if (template) {
    let url: URL;
    try { url = new URL(template); } catch { throw new ServiceUnavailableException('The recording layout URL is invalid.'); }
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || url.pathname !== '/recording-renderer') {
      throw new ServiceUnavailableException('Set the recording layout to the public HTTPS /recording-renderer URL without query parameters.');
    }
  }
  // Room composite subscribes to the whole room, not the host's local tracks.
  return { layout: 'grid', audioOnly: false, videoOnly: false,
    encodingOptions: EncodingOptionsPreset.H264_720P_30,
    ...(template ? { customBaseUrl: template } : {}) };
}

@Injectable()
export class LiveKitRecordingService {
  constructor(private readonly storage: B2StorageService) {}
  get configured() { return Boolean(process.env.LIVEKIT_URL && process.env.LIVEKIT_API_KEY && process.env.LIVEKIT_API_SECRET); }
  private client() {
    if (!this.configured) throw new ServiceUnavailableException('LiveKit recording is not configured.');
    const url = new URL(process.env.LIVEKIT_URL!);
    if (url.protocol === 'wss:') url.protocol = 'https:';
    if (url.protocol === 'ws:') url.protocol = 'http:';
    return new EgressClient(url.origin, process.env.LIVEKIT_API_KEY, process.env.LIVEKIT_API_SECRET, { requestTimeout: 10 });
  }
  private roomClient() {
    if (!this.configured) throw new ServiceUnavailableException('LiveKit recording is not configured.');
    const url = new URL(process.env.LIVEKIT_URL!);
    if (url.protocol === 'wss:') url.protocol = 'https:';
    if (url.protocol === 'ws:') url.protocol = 'http:';
    return new RoomServiceClient(url.origin, process.env.LIVEKIT_API_KEY, process.env.LIVEKIT_API_SECRET, { requestTimeout: 10 });
  }
  async updateRoomMetadata(roomName: string, metadata: Record<string, unknown>) {
    try {
      const client=this.roomClient(), rooms=await client.listRooms([roomName]);
      let previous={}; try { previous=JSON.parse(rooms[0]?.metadata || '{}'); } catch {}
      await client.updateRoomMetadata(roomName, JSON.stringify({...previous,...metadata}));
    } catch { /* Room might not be active or egress ended */ }
  }
  start(roomName: string, objectKey: string) {
    return this.client().startRoomCompositeEgress(roomName, new EncodedFileOutput({
      fileType: EncodedFileType.MP4, filepath: objectKey, disableManifest: true,
      output: { case: 's3', value: this.storage.egressUpload() },
    }), recordingOptions());
  }
  stop(egressId: string) { return this.client().stopEgress(egressId); }
  list(roomName: string) { return this.client().listEgress({ roomName }); }
}
