/** A single character ready to be played by an AudioOutput. */
export interface ScheduledCharacter {
  /** Absolute stream index. */
  index: number;
  char: string;
  groupIndex: number;
  /** 0-based position inside the five-character group. */
  indexInGroup: number;
  /** Absolute audio-clock start time in seconds. */
  startTime: number;
  /** Sound duration in seconds, excluding the trailing gap. */
  duration: number;
  /** 3T inside a group, 7T after the fifth character. */
  gapAfter: number;
  wpm: number;
  toneHz: number;
}

export interface AudioOutput {
  schedule(character: ScheduledCharacter): void;
  stop(): void;
}

export interface AudioClock {
  now(): number;
}

export type AudioBackendState =
  | 'running'
  | 'suspended'
  | 'closed'
  | 'interrupted';

/**
 * A complete audio backend: output plus clock and lifecycle. Browser and fake
 * implementations both satisfy this, so the engine is testable in Node.
 */
export interface AudioBackend extends AudioOutput, AudioClock {
  readonly state: AudioBackendState;
  unlock(): Promise<void>;
  resume(): Promise<void>;
  suspend(): Promise<void>;
  close(): Promise<void>;
  setVolume(volume: number): void;
  onStateChange?(listener: (state: AudioBackendState) => void): () => void;
}
