import { DEFAULT_PREFERENCES, OUTPUT_GAIN } from '../config';
import { validateActiveSet, type Rng } from '../core/stream';
import { assertWpm } from '../core/timing';
import {
  requestScreenWakeLock,
  configurePlaybackAudioSession,
  startSilentAudioFallback,
  stopSilentAudioFallback,
  type WakeLockHandle,
} from './mobile';
import { MorseScheduler } from './scheduler';
import { assertToneHz } from './synth';
import type { AudioBackend } from './types';
import { WebAudioOutput } from './webAudio';

export type EngineState =
  | 'idle'
  | 'starting'
  | 'running'
  | 'paused'
  | 'stopped'
  | 'error'
  | 'closed';

export interface EngineStatus {
  state: EngineState;
  error?: string;
}

export interface EngineTimer {
  setInterval(callback: () => void, milliseconds: number): number;
  clearInterval(id: number): void;
}

export interface AudioEngineOptions {
  activeSet: readonly string[];
  rng?: Rng;
  wpm?: number;
  toneHz?: number;
  volume?: number;
  lookAheadSeconds?: number;
  startDelaySeconds?: number;
  tickIntervalMs?: number;
  maxCharacters?: number;
  onStatus?: (status: EngineStatus) => void;
  backendFactory?: () => Promise<AudioBackend>;
  timer?: EngineTimer;
  wakeLockRequester?: () => Promise<WakeLockHandle | null>;
}

const defaultTimer: EngineTimer = {
  setInterval: (callback, milliseconds) =>
    globalThis.setInterval(callback, milliseconds) as unknown as number,
  clearInterval: (id) =>
    globalThis.clearInterval(id as unknown as ReturnType<typeof setInterval>),
};

type AudioContextConstructor = new (options?: AudioContextOptions) => AudioContext;

function getAudioContextConstructor(): AudioContextConstructor | null {
  if (typeof window === 'undefined') {
    return null;
  }
  const candidate = window as Window & {
    webkitAudioContext?: AudioContextConstructor;
  };
  return (
    (window.AudioContext as AudioContextConstructor | undefined) ??
    candidate.webkitAudioContext ??
    null
  );
}

/**
 * Create the real browser backend. Must be called from a user gesture (the
 * AudioContext is constructed synchronously before the first await).
 */
export async function createWebAudioBackend(options: {
  volume?: number;
} = {}): Promise<AudioBackend> {
  const Constructor = getAudioContextConstructor();
  if (!Constructor) {
    throw new Error('Web Audio is not supported in this browser.');
  }
  // Set the playback session before creating/resuming the context on iOS.
  configurePlaybackAudioSession();
  const context = new Constructor({ latencyHint: 'interactive' });
  // Kick off resume while still inside the user-gesture task.
  void context.resume();
  return new WebAudioOutput(context, { volume: options.volume });
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function assertVolume(volume: number): void {
  if (!Number.isFinite(volume) || volume < 0 || volume > 1) {
    throw new RangeError('volume must be between 0 and 1.');
  }
}

/**
 * High-level audio lifecycle. Owns the backend, scheduler, tick timer, wake
 * lock, and visibility handling. The UI only calls start/pause/resume/stop and
 * reads scheduler state.
 */
export class AudioEngine {
  private readonly activeSet: readonly string[];
  private readonly rng: Rng | undefined;
  private readonly lookAheadSeconds: number | undefined;
  private readonly startDelaySeconds: number | undefined;
  private readonly tickIntervalMs: number;
  private readonly maxCharacters: number | undefined;
  private readonly onStatus: ((status: EngineStatus) => void) | undefined;
  private readonly backendFactory: () => Promise<AudioBackend>;
  private readonly timer: EngineTimer;
  private readonly wakeLockRequester: () => Promise<WakeLockHandle | null>;

  private wpmValue: number;
  private toneHzValue: number;
  private volumeValue: number;

  private backend: AudioBackend | null = null;
  private scheduler: MorseScheduler | null = null;
  private stateValue: EngineState = 'idle';
  private errorValue: string | undefined;
  private tickTimer: number | null = null;
  private wakeLockHandle: WakeLockHandle | null = null;
  private unsubscribeBackendState: (() => void) | null = null;

  private visibilityAttached = false;
  private onVisibilityChange: (() => void) | null = null;
  private onPageHide: (() => void) | null = null;

  constructor(options: AudioEngineOptions) {
    validateActiveSet(options.activeSet);
    this.activeSet = options.activeSet;
    this.rng = options.rng;
    this.lookAheadSeconds = options.lookAheadSeconds;
    this.startDelaySeconds = options.startDelaySeconds;
    this.tickIntervalMs = options.tickIntervalMs ?? 100;
    this.maxCharacters = options.maxCharacters;
    this.onStatus = options.onStatus;

    this.wpmValue = options.wpm ?? DEFAULT_PREFERENCES.wpm;
    this.toneHzValue = options.toneHz ?? DEFAULT_PREFERENCES.toneHz;
    this.volumeValue = options.volume ?? OUTPUT_GAIN;

    assertWpm(this.wpmValue);
    assertToneHz(this.toneHzValue);
    assertVolume(this.volumeValue);
    if (!Number.isFinite(this.tickIntervalMs) || this.tickIntervalMs <= 0) {
      throw new RangeError('tickIntervalMs must be positive.');
    }
    this.timer = options.timer ?? defaultTimer;
    this.wakeLockRequester = options.wakeLockRequester ?? requestScreenWakeLock;
    this.backendFactory =
      options.backendFactory ??
      (() => createWebAudioBackend({ volume: this.volumeValue }));
  }

  get state(): EngineState {
    return this.stateValue;
  }

  get error(): string | undefined {
    return this.errorValue;
  }

  get wpm(): number {
    return this.wpmValue;
  }

  get toneHz(): number {
    return this.toneHzValue;
  }

  get volume(): number {
    return this.volumeValue;
  }

  getStatus(): EngineStatus {
    return this.errorValue === undefined
      ? { state: this.stateValue }
      : { state: this.stateValue, error: this.errorValue };
  }

  getScheduler(): MorseScheduler | null {
    return this.scheduler;
  }

  tick(): void {
    if (this.stateValue === 'running') {
      this.scheduler?.tick();
    }
  }

  async start(): Promise<void> {
    if (this.stateValue === 'running' || this.stateValue === 'starting') {
      return;
    }
    if (this.stateValue === 'paused') {
      await this.resume();
      return;
    }
    if (this.stateValue === 'closed') {
      this.setState('idle');
    }

    this.setState('starting');
    try {
      if (!this.backend) {
        this.backend = await this.backendFactory();
      }
      this.backend.setVolume(this.volumeValue);
      await this.backend.unlock();
      this.subscribeBackendState();
      this.attachVisibility();

      this.scheduler = this.createScheduler();
      this.scheduler.start();
      this.startTickTimer();
      this.setState('running');
      void this.acquireWakeLock();
    } catch (error) {
      this.stopTickTimer();
      this.scheduler?.stop();
      this.scheduler = null;
      stopSilentAudioFallback();
      this.setState('error', errorMessage(error));
    }
  }

  /**
   * Start a fresh random stream on the existing backend. Used after a pause:
   * the pause overlay restarts the session with reset statistics instead of
   * resuming the old stream.
   */
  async restart(): Promise<void> {
    if (!this.backend) {
      await this.start();
      return;
    }

    this.stopTickTimer();
    this.scheduler?.stop();
    this.scheduler = null;
    this.setState('starting');
    try {
      startSilentAudioFallback();
      await this.backend.resume();
      this.backend.setVolume(this.volumeValue);
      this.scheduler = this.createScheduler();
      this.scheduler.start();
      this.startTickTimer();
      this.setState('running');
      void this.acquireWakeLock();
    } catch (error) {
      this.stopTickTimer();
      this.scheduler?.stop();
      this.scheduler = null;
      stopSilentAudioFallback();
      this.setState('error', errorMessage(error));
    }
  }

  private createScheduler(): MorseScheduler {
    if (!this.backend) {
      throw new Error('Audio backend is not initialized.');
    }
    return new MorseScheduler({
      activeSet: this.activeSet,
      rng: this.rng,
      clock: this.backend,
      output: this.backend,
      wpm: this.wpmValue,
      toneHz: this.toneHzValue,
      lookAheadSeconds: this.lookAheadSeconds,
      startDelaySeconds: this.startDelaySeconds,
      maxCharacters: this.maxCharacters,
    });
  }

  async pause(): Promise<void> {
    if (this.stateValue !== 'running') {
      return;
    }
    this.setState('paused');
    this.stopTickTimer();
    await this.releaseWakeLock();
    stopSilentAudioFallback();
    try {
      await this.backend?.suspend();
    } catch (error) {
      this.scheduler?.stop();
      this.scheduler = null;
      this.setState('error', errorMessage(error));
    }
  }

  async resume(): Promise<void> {
    if (this.stateValue !== 'paused') {
      return;
    }
    this.setState('starting');
    try {
      startSilentAudioFallback();
      await this.backend?.resume();
      this.scheduler?.tick();
      this.startTickTimer();
      this.setState('running');
      void this.acquireWakeLock();
    } catch (error) {
      this.stopTickTimer();
      stopSilentAudioFallback();
      this.setState('error', errorMessage(error));
    }
  }

  async stop(): Promise<void> {
    if (
      this.stateValue === 'stopped' ||
      this.stateValue === 'idle' ||
      this.stateValue === 'closed'
    ) {
      return;
    }
    this.stopTickTimer();
    this.scheduler?.stop();
    this.scheduler = null;
    stopSilentAudioFallback();
    await this.releaseWakeLock();
    this.setState('stopped');
  }

  async close(): Promise<void> {
    this.stopTickTimer();
    this.scheduler?.stop();
    this.scheduler = null;
    stopSilentAudioFallback();
    await this.releaseWakeLock();
    this.detachVisibility();
    this.unsubscribeBackendState?.();
    this.unsubscribeBackendState = null;

    if (this.backend) {
      try {
        await this.backend.close();
      } finally {
        this.backend = null;
      }
    }
    this.setState('closed');
  }

  setWpm(wpm: number): void {
    assertWpm(wpm);
    this.wpmValue = wpm;
    this.scheduler?.setWpm(wpm);
  }

  setToneHz(toneHz: number): void {
    assertToneHz(toneHz);
    this.toneHzValue = toneHz;
    this.scheduler?.setToneHz(toneHz);
  }

  setVolume(volume: number): void {
    assertVolume(volume);
    this.volumeValue = volume;
    this.backend?.setVolume(volume);
  }

  /**
   * Called from the document visibility/pagehide handlers and exposed for
   * tests. Visibility never auto-resumes; the UI asks for a tap.
   */
  async handleVisibilityChange(visible: boolean): Promise<void> {
    if (!visible && this.stateValue === 'running') {
      await this.pause();
    }
  }

  private setState(state: EngineState, error?: string): void {
    if (this.stateValue === state && this.errorValue === error) {
      return;
    }
    this.stateValue = state;
    this.errorValue = error;
    this.onStatus?.(this.getStatus());
  }

  private startTickTimer(): void {
    if (this.tickTimer !== null) {
      return;
    }
    this.tickTimer = this.timer.setInterval(() => {
      this.scheduler?.tick();
    }, this.tickIntervalMs);
  }

  private stopTickTimer(): void {
    if (this.tickTimer === null) {
      return;
    }
    this.timer.clearInterval(this.tickTimer);
    this.tickTimer = null;
  }

  private async acquireWakeLock(): Promise<void> {
    if (this.wakeLockHandle) {
      return;
    }
    try {
      const handle = await this.wakeLockRequester();
      if (!handle) {
        return;
      }
      if (this.stateValue === 'running' || this.stateValue === 'starting') {
        this.wakeLockHandle = handle;
      } else {
        await handle.release();
      }
    } catch {
      // Wake lock is optional.
    }
  }

  private async releaseWakeLock(): Promise<void> {
    const handle = this.wakeLockHandle;
    this.wakeLockHandle = null;
    if (handle) {
      try {
        await handle.release();
      } catch {
        // Ignore release failures.
      }
    }
  }

  private subscribeBackendState(): void {
    if (this.unsubscribeBackendState || !this.backend?.onStateChange) {
      return;
    }
    this.unsubscribeBackendState = this.backend.onStateChange((state) => {
      if (this.stateValue !== 'running') {
        return;
      }
      if (state === 'suspended' || state === 'interrupted') {
        this.stopTickTimer();
        void this.releaseWakeLock();
        this.setState('paused');
      } else if (state === 'closed') {
        this.stopTickTimer();
        this.scheduler = null;
        this.backend = null;
        void this.releaseWakeLock();
        this.setState('error', 'Audio context closed unexpectedly.');
      }
    });
  }

  private attachVisibility(): void {
    if (this.visibilityAttached || typeof document === 'undefined') {
      return;
    }
    this.onVisibilityChange = () => {
      void this.handleVisibilityChange(document.visibilityState === 'visible');
    };
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    if (typeof window !== 'undefined') {
      this.onPageHide = () => {
        void this.handleVisibilityChange(false);
      };
      window.addEventListener('pagehide', this.onPageHide);
    }
    this.visibilityAttached = true;
  }

  private detachVisibility(): void {
    if (!this.visibilityAttached) {
      return;
    }
    if (this.onVisibilityChange) {
      document.removeEventListener('visibilitychange', this.onVisibilityChange);
    }
    if (this.onPageHide && typeof window !== 'undefined') {
      window.removeEventListener('pagehide', this.onPageHide);
    }
    this.onVisibilityChange = null;
    this.onPageHide = null;
    this.visibilityAttached = false;
  }
}
