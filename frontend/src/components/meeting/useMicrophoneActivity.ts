'use client';
import { useEffect } from 'react';
import { Room, RoomEvent } from 'livekit-client';
import { meetingRequest } from '@/lib/meeting-api';

// Every participant reports their own positive microphone transitions, including
// brief unmutes between server snapshots. No audio, levels or speech leaves here.
export function useMicrophoneActivity(room: Room, meetingId: string) {
  useEffect(() => {
    const controller = new AbortController();
    let active = false, queued = false, sending = false, attempts = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const send = async () => {
      if (sending || !queued || controller.signal.aborted) return;
      sending = true; queued = false;
      try { await meetingRequest(`/${meetingId}/microphone-activity`, {}, controller.signal); attempts = 0; }
      catch { if (!controller.signal.aborted && ++attempts < 3) queued = true; }
      finally { sending = false; if (queued && !controller.signal.aborted) timer = setTimeout(() => void send(), 2000); }
    };
    const update = () => {
      const next = room.localParticipant.isMicrophoneEnabled;
      if (next && !active) { queued = true; attempts = 0; void send(); }
      active = next;
    };
    const reconnect = () => { active = false; update(); };
    const events = [RoomEvent.LocalTrackPublished, RoomEvent.LocalTrackUnpublished, RoomEvent.TrackMuted, RoomEvent.TrackUnmuted];
    events.forEach(event => room.on(event, update)); room.on(RoomEvent.Reconnected, reconnect); update();
    return () => { controller.abort(); clearTimeout(timer); events.forEach(event => room.off(event, update)); room.off(RoomEvent.Reconnected, reconnect); };
  }, [room, meetingId]);
}
