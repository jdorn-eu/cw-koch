import type {
  AudioBackend,
  AudioBackendState,
  AudioClock,
  AudioOutput,
  ScheduledCharacter,
} from './types';

export class FakeClock implements AudioClock {
  private time: number;

  constructor(startTime = 0) {
    if (!Number.isFinite(startTime) || startTime < 0) {
      throw new RangeError('Clock start time must be a non-negative finite number.');
    }
    this.time = startTime;
  }

  now(): number {
    return this.time;
  }

  advance(seconds: number): void {
    if (!Number.isFinite(seconds) || seconds < 0) {
      throw new RangeError('Clock advance must be a non-negative finite number.');
    }
    this.time += seconds;
  }

  set(seconds: number): void {
    if (!Number.isFinite(seconds) || seconds < 0) {
      throw new RangeError('Clock time must be a non-negative finite number.');
    }
    this.time = seconds;
  }
}

export class FakeAudioOutput implements AudioOutput {
  readonly scheduled: ScheduledCharacter[] = [];
  stopCalls = 0;

  schedule(character: ScheduledCharacter): void {
    this.scheduled.push(character);
  }

  stop(): void {
    this.stopCalls += 1;
  }

  reset(): void {
    this.scheduled.length = 0;
    this.stopCalls = 0;
  }
}


/**
 * Complete fake backend for engine tests. It owns a FakeClock and a
 * FakeAudioOutput and tracks lifecycle calls.
 */
export class FakeAudioBackend implements AudioBackend {
  readonly clock: FakeClock;
  readonly output: FakeAudioOutput;
  private stateValue: AudioBackendState = 'suspended';
  private readonly listeners = new Set<(state: AudioBackendState) => void>();
  private volumeValue = 1;

  unlockCalls = 0;
  resumeCalls = 0;
  suspendCalls = 0;
  closeCalls = 0;

  constructor(clock: FakeClock = new FakeClock()) {
    this.clock = clock;
    this.output = new FakeAudioOutput();
  }

  get state(): AudioBackendState {
    return this.stateValue;
  }

  get volume(): number {
    return this.volumeValue;
  }

  get scheduled(): readonly ScheduledCharacter[] {
    return this.output.scheduled;
  }

  get stopCalls(): number {
    return this.output.stopCalls;
  }

  now(): number {
    return this.clock.now();
  }

  schedule(character: ScheduledCharacter): void {
    if (this.stateValue === 'closed') {
      throw new Error('Cannot schedule on a closed backend.');
    }
    this.output.schedule(character);
  }

  stop(): void {
    this.output.stop();
  }

  setVolume(volume: number): void {
    if (!Number.isFinite(volume) || volume < 0 || volume > 1) {
      throw new RangeError('volume must be between 0 and 1.');
    }
    this.volumeValue = volume;
  }

  async unlock(): Promise<void> {
    this.unlockCalls += 1;
    this.setState('running');
  }

  async resume(): Promise<void> {
    this.resumeCalls += 1;
    this.setState('running');
  }

  async suspend(): Promise<void> {
    this.suspendCalls += 1;
    this.setState('suspended');
  }

  async close(): Promise<void> {
    this.closeCalls += 1;
    this.output.stop();
    this.setState('closed');
  }

  onStateChange(listener: (state: AudioBackendState) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Simulate an OS/browser interruption. */
  simulateState(state: AudioBackendState): void {
    this.setState(state);
  }

  private setState(state: AudioBackendState): void {
    if (this.stateValue === state) {
      return;
    }
    this.stateValue = state;
    for (const listener of this.listeners) {
      listener(state);
    }
  }
}
