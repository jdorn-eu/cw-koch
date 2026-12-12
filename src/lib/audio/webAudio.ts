import { OUTPUT_GAIN } from '../config';
import { stopSilentAudioFallback, unlockAudioContext } from './mobile';
import { CharacterPcmCache } from './synth';
import type {
  AudioBackend,
  AudioBackendState,
  AudioClock,
  AudioOutput,
  ScheduledCharacter,
} from './types';

export interface WebAudioOutputOptions {
  volume?: number;
  cache?: CharacterPcmCache;
}

function assertVolume(volume: number): void {
  if (!Number.isFinite(volume) || volume < 0 || volume > 1) {
    throw new RangeError('volume must be between 0 and 1.');
  }
}

/**
 * Web Audio implementation of AudioOutput. The AudioContext must be created by
 * the caller from a user gesture; this class never creates one.
 */
export class WebAudioOutput implements AudioBackend, AudioOutput, AudioClock {
  private readonly context: AudioContext;
  private readonly master: GainNode;
  private readonly cache: CharacterPcmCache;
  private readonly sources = new Set<AudioBufferSourceNode>();

  constructor(context: AudioContext, options: WebAudioOutputOptions = {}) {
    this.context = context;
    this.cache = options.cache ?? new CharacterPcmCache(context.sampleRate);
    this.master = context.createGain();
    const volume = options.volume ?? OUTPUT_GAIN;
    assertVolume(volume);
    this.master.gain.value = volume;
    this.master.connect(context.destination);
  }

  now(): number {
    return this.context.currentTime;
  }

  schedule(character: ScheduledCharacter): void {
    const pcm = this.cache.get(character.char, character.wpm, character.toneHz);
    const buffer = this.context.createBuffer(1, pcm.length, this.cache.sampleRate);
    buffer.getChannelData(0).set(pcm);

    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.connect(this.master);
    const startTime = Math.max(
      character.startTime,
      this.context.currentTime + 0.005,
    );
    source.onended = () => {
      this.sources.delete(source);
    };
    this.sources.add(source);
    source.start(startTime);
  }

  stop(): void {
    for (const source of this.sources) {
      try {
        source.stop();
      } catch {
        // Already stopped; nothing to do.
      }
    }
    this.sources.clear();
  }

  setVolume(volume: number): void {
    assertVolume(volume);
    this.master.gain.setValueAtTime(volume, this.context.currentTime);
  }

  get state(): AudioBackendState {
    return this.context.state as AudioBackendState;
  }

  async unlock(): Promise<void> {
    await unlockAudioContext(this.context);
  }

  onStateChange(listener: (state: AudioBackendState) => void): () => void {
    const handler = () => listener(this.state);
    this.context.addEventListener('statechange', handler);
    return () => this.context.removeEventListener('statechange', handler);
  }

  async resume(): Promise<void> {
    if (this.context.state !== 'running') {
      await this.context.resume();
    }
  }

  async suspend(): Promise<void> {
    if (this.context.state === 'running') {
      await this.context.suspend();
    }
  }

  async close(): Promise<void> {
    this.stop();
    stopSilentAudioFallback();
    this.master.disconnect();
    if (this.context.state !== 'closed') {
      await this.context.close();
    }
  }

  get scheduledSourceCount(): number {
    return this.sources.size;
  }
}
