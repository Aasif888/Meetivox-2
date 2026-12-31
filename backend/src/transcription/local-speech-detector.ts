import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readdir, lstat, rm } from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { NonRealTimeVAD } from '@ricky0123/vad-node';
import { TranscriptionFailure } from './transcription-provider';

// The model and its weights ship with the package. No model/audio network calls.
// One worker runs one recording at a time; keep its recurrent state isolated.
@Injectable()
export class LocalSpeechDetector implements OnModuleInit, OnModuleDestroy {
  private cleanupTimer?: ReturnType<typeof setInterval>;
  private async removeAbandonedFiles() {
    // Jobs have a ten-minute bound. Clean only this component's old directories;
    // never follow symlinks or touch another service's temporary files.
    for (const entry of await readdir(tmpdir(), { withFileTypes: true })) {
      if (!entry.isDirectory() || !/^meetivox-vad-[A-Za-z0-9]+$/.test(entry.name)) continue;
      const directory = join(tmpdir(), entry.name);
      const metadata = await lstat(directory).catch(() => null);
      if (metadata?.isDirectory() && Date.now() - metadata.mtimeMs > 3600000)
        await rm(directory, { recursive: true, force: true }).catch(() => {});
    }
  }
  onModuleInit() {
    void this.removeAbandonedFiles().catch(() => {});
    this.cleanupTimer = setInterval(() => void this.removeAbandonedFiles().catch(() => {}), 1800000);
    this.cleanupTimer.unref();
  }
  onModuleDestroy() { clearInterval(this.cleanupTimer); }
  private model?: Promise<NonRealTimeVAD>;
  private async detector() {
    // Set before the native runtime loads; local detection sends no telemetry.
    process.env.ORT_DISABLE_TELEMETRY = '1';
    this.model ??= import('@ricky0123/vad-node').then(vad => vad.NonRealTimeVAD.new({
      positiveSpeechThreshold: 0.3, negativeSpeechThreshold: 0.15,
      minSpeechFrames: 1, frameSamples: 1536, preSpeechPadFrames: 1,
    })).catch(() => { this.model = undefined; throw new TranscriptionFailure('VAD_UNAVAILABLE'); });
    return this.model;
  }

  async detect(url: string, bytes: number, duration: number, signal?: AbortSignal): Promise<boolean> {
    if (!Number.isSafeInteger(bytes) || bytes <= 0 || bytes > 1_000_000_000) throw new TranscriptionFailure('INVALID_AUDIO');
    const abort = AbortSignal.any([AbortSignal.timeout(600000), ...(signal ? [signal] : [])]);
    const directory = await mkdtemp(join(tmpdir(), 'meetivox-vad-'));
    const file = join(directory, 'audio');
    try {
      // Download through fetch, not a command-line URL. Signed URLs stay private.
      // Temporary files are private and removed on all normal/error/abort paths.
      let received = 0;
      try {
        const response = await fetch(url, { signal: abort, redirect: 'error' });
        if (!response.ok || !response.body) { await response.body?.cancel(); throw new Error('Storage'); }
        const limit = new Transform({ transform(chunk, _encoding, callback) {
          received += chunk.length;
          callback(received > bytes || received > 1_000_000_000 ? new Error('Size mismatch') : null, chunk);
        } });
        await pipeline(Readable.fromWeb(response.body as any), limit, createWriteStream(file, { mode: 0o600 }), { signal: abort });
        if (!received || received !== bytes) throw new Error('Incomplete audio');
      } catch { throw new TranscriptionFailure(abort.aborted ? 'INTERRUPTED' : 'STORAGE_UNAVAILABLE'); }
      return await this.detectFile(file, duration, abort);
    } finally { await rm(directory, { recursive: true, force: true }); }
  }

  // Exposed separately for deterministic local audio regression fixtures.
  async detectFile(file: string, duration: number, signal?: AbortSignal): Promise<boolean> {
    if (!Number.isFinite(duration) || duration <= 0 || duration > 14400) throw new TranscriptionFailure('INVALID_AUDIO');
    const model = await this.detector();
    const processor = model.frameProcessor!;
    processor.endSegment(); processor.resume();
    const decoder = spawn(process.env.FFMPEG_PATH || 'ffmpeg', [
      '-nostdin', '-v', 'error', '-xerror', '-i', file, '-map', '0:a:0', '-vn',
      '-ac', '1', '-ar', '16000', '-f', 'f32le', 'pipe:1',
    ], { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true, signal });
    // Attach immediately, so spawn failure cannot become an unhandled rejection.
    const finished = once(decoder, 'close').catch(() => [-1]);
    let pending = Buffer.alloc(0), samples = 0, speech = false;
    const frameBytes = 1536 * 4;
    const check = async (data: Buffer) => {
      const frame = new Float32Array(1536);
      let peak = 0;
      for (let i = 0; i < data.length / 4; i++) {
        const value = data.readFloatLE(i * 4);
        if (!Number.isFinite(value)) throw new TranscriptionFailure('INVALID_AUDIO');
        frame[i] = value; peak = Math.max(peak, Math.abs(value));
      }
      // Lift quiet speech for detection only; no loudness cutoff or duration gate.
      const gain = peak > 0 ? Math.min(30, Math.max(1, 0.1 / peak)) : 1;
      if (gain > 1) for (let i = 0; i < frame.length; i++) frame[i] *= gain;
      const result = await processor.process(frame);
      if (!result.probs || !Number.isFinite(result.probs.isSpeech)) throw new TranscriptionFailure('VAD_UNAVAILABLE');
      // Below the model's usual 0.5 threshold, with no minimum utterance length.
      // A single confident frame preserves short replies without treating a
      // weak isolated noise probability as speech.
      if (result.probs.isSpeech >= 0.3) speech = true;
    };
    try {
      for await (const chunk of decoder.stdout) {
        pending = Buffer.concat([pending, chunk]);
        while (pending.length >= frameBytes) {
          samples += 1536;
          if (samples > 16000 * 14402) throw new TranscriptionFailure('INVALID_AUDIO');
          if (!speech) await check(pending.subarray(0, frameBytes));
          pending = pending.subarray(frameBytes);
        }
      }
      if (pending.length % 4) throw new TranscriptionFailure('INVALID_AUDIO');
      samples += pending.length / 4;
      if (pending.length && !speech) await check(pending);
      const [code] = await finished;
      if (signal?.aborted) throw new TranscriptionFailure('INTERRUPTED');
      if (code !== 0 || !samples || Math.abs(samples / 16000 - duration) > Math.max(1, duration * 0.02))
        throw new TranscriptionFailure('INVALID_AUDIO');
      return speech;
    } catch (error) {
      if (error instanceof TranscriptionFailure) throw error;
      throw new TranscriptionFailure(signal?.aborted ? 'INTERRUPTED' : 'VAD_UNAVAILABLE');
    } finally {
      decoder.kill(); await finished; processor.endSegment();
    }
  }
}
