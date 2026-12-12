import { describe, expect, it } from 'vitest';
import {
  AudioEngine,
  type EngineStatus,
  type EngineTimer,
} from '../../src/lib/audio/engine';
import { FakeAudioBackend } from '../../src/lib/audio/fake';
import type { WakeLockHandle } from '../../src/lib/audio/mobile';

class FakeTimer implements EngineTimer {
  private readonly callbacks = new Map<number, () => void>();
  private nextId = 1;

  setInterval(callback: () => void): number {
    const id = this.nextId;
    this.nextId += 1;
    this.callbacks.set(id, callback);
    return id;
  }

  clearInterval(id: number): void {
    this.callbacks.delete(id);
  }

  tick(): void {
    for (const callback of [...this.callbacks.values()]) {
      callback();
    }
  }

  get activeCount(): number {
    return this.callbacks.size;
  }
}

class FakeWakeLock implements WakeLockHandle {
  releases = 0;

  async release(): Promise<void> {
    this.releases += 1;
  }
}

interface Harness {
  engine: AudioEngine;
  backend: FakeAudioBackend;
  timer: FakeTimer;
  wakeLocks: FakeWakeLock[];
}

async function createHarness(options: {
  wpm?: number;
  toneHz?: number;
  volume?: number;
  maxCharacters?: number;
  lookAheadSeconds?: number;
  startDelaySeconds?: number;
  backendFactory?: () => Promise<FakeAudioBackend>;
  wakeLockRequester?: () => Promise<WakeLockHandle | null>;
  onStatus?: (status: EngineStatus) => void;
} = {}): Promise<Harness> {
  const backend = new FakeAudioBackend();
  const timer = new FakeTimer();
  const wakeLocks: FakeWakeLock[] = [];
  const harness: Harness = {
    engine: undefined as unknown as AudioEngine,
    backend,
    timer,
    wakeLocks,
  };

  const wakeLockRequester =
    options.wakeLockRequester ??
    (async () => {
      const handle = new FakeWakeLock();
      harness.wakeLocks.push(handle);
      return handle;
    });

  harness.engine = new AudioEngine({
    activeSet: ['K'],
    rng: () => 0,
    wpm: options.wpm,
    toneHz: options.toneHz,
    volume: options.volume,
    maxCharacters: options.maxCharacters,
    lookAheadSeconds: options.lookAheadSeconds ?? 10,
    startDelaySeconds: options.startDelaySeconds ?? 0.5,
    tickIntervalMs: 100,
    backendFactory: options.backendFactory ?? (async () => backend),
    timer,
    wakeLockRequester,
    onStatus: options.onStatus,
  });

  return harness;
}

async function flushAsync(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe('audio engine lifecycle', () => {
  it('starts, unlocks audio, schedules, starts the tick timer, and locks the screen', async () => {
    const { engine, backend, timer, wakeLocks } = await createHarness();

    await engine.start();

    expect(engine.state).toBe('running');
    expect(backend.state).toBe('running');
    expect(backend.unlockCalls).toBe(1);
    expect(engine.getScheduler()).not.toBeNull();
    expect(backend.scheduled.length).toBeGreaterThan(0);
    expect(timer.activeCount).toBe(1);
    expect(wakeLocks).toHaveLength(1);
    expect(wakeLocks[0].releases).toBe(0);
  });

  it('caps the first scheduler at maxCharacters', async () => {
    const { engine, backend, timer } = await createHarness({
      maxCharacters: 3,
      startDelaySeconds: 0,
      lookAheadSeconds: 10,
    });

    await engine.start();
    backend.clock.advance(100);
    timer.tick();

    expect(engine.getScheduler()?.getScheduled()).toHaveLength(3);
    expect(backend.scheduled).toHaveLength(3);
  });

  it('caps a restarted scheduler at maxCharacters', async () => {
    const { engine, backend, timer } = await createHarness({
      maxCharacters: 3,
      startDelaySeconds: 0,
      lookAheadSeconds: 10,
    });

    await engine.start();
    await engine.restart();
    backend.clock.advance(100);
    timer.tick();

    const restarted = engine.getScheduler()?.getScheduled() ?? [];
    expect(restarted).toHaveLength(3);
    expect(restarted[0].groupIndex).toBe(0);
  });

  it('pauses by suspending audio, stopping the timer, and releasing the wake lock', async () => {
    const { engine, backend, timer, wakeLocks } = await createHarness();
    await engine.start();
    const scheduledBefore = backend.scheduled.length;

    await engine.pause();

    expect(engine.state).toBe('paused');
    expect(backend.suspendCalls).toBe(1);
    expect(backend.state).toBe('suspended');
    expect(timer.activeCount).toBe(0);
    expect(wakeLocks[0].releases).toBe(1);
    expect(backend.scheduled.length).toBe(scheduledBefore);
    expect(engine.getScheduler()).not.toBeNull();
  });

  it('resumes and reacquires the wake lock', async () => {
    const { engine, backend, timer, wakeLocks } = await createHarness();
    await engine.start();
    await engine.pause();
    await engine.resume();

    expect(engine.state).toBe('running');
    expect(backend.resumeCalls).toBe(1);
    expect(timer.activeCount).toBe(1);
    expect(wakeLocks).toHaveLength(2);
  });

  it('treats start while paused as resume', async () => {
    const { engine, backend } = await createHarness();
    await engine.start();
    await engine.pause();
    await engine.start();

    expect(engine.state).toBe('running');
    expect(backend.resumeCalls).toBe(1);
  });

  it('is idempotent while running', async () => {
    const { engine, backend } = await createHarness();
    await engine.start();
    const count = backend.scheduled.length;
    await engine.start();
    expect(backend.scheduled.length).toBe(count);
  });

  it('restarts on the same backend with a fresh scheduler after a pause', async () => {
    const { engine, backend, timer, wakeLocks } = await createHarness({
      startDelaySeconds: 0.5,
      lookAheadSeconds: 10,
    });
    await engine.start();
    const oldScheduler = engine.getScheduler();
    await engine.pause();

    await engine.restart();

    expect(engine.state).toBe('running');
    expect(backend.resumeCalls).toBe(1);
    expect(engine.getScheduler()).not.toBe(oldScheduler);
    expect(engine.getScheduler()).not.toBeNull();
    expect(backend.scheduled.length).toBeGreaterThan(0);
    expect(timer.activeCount).toBe(1);
    expect(wakeLocks.length).toBe(2);
  });

  it('stops the scheduler and timer but keeps the backend for a restart', async () => {
    const { engine, backend, timer, wakeLocks } = await createHarness();
    await engine.start();

    await engine.stop();

    expect(engine.state).toBe('stopped');
    expect(engine.getScheduler()).toBeNull();
    expect(backend.stopCalls).toBe(1);
    expect(timer.activeCount).toBe(0);
    expect(wakeLocks[0].releases).toBe(1);

    await engine.start();
    expect(engine.state).toBe('running');
    expect(backend.unlockCalls).toBe(2);
    expect(engine.getScheduler()).not.toBeNull();
  });

  it('closes the backend and releases hooks', async () => {
    const { engine, backend, timer, wakeLocks } = await createHarness();
    await engine.start();

    await engine.close();

    expect(engine.state).toBe('closed');
    expect(engine.getScheduler()).toBeNull();
    expect(backend.closeCalls).toBe(1);
    expect(timer.activeCount).toBe(0);
    expect(wakeLocks[0].releases).toBe(1);
  });

  it('auto-pauses on hidden visibility and does not auto-resume', async () => {
    const { engine, backend } = await createHarness();
    await engine.start();

    await engine.handleVisibilityChange(false);
    expect(engine.state).toBe('paused');
    expect(backend.suspendCalls).toBe(1);

    await engine.handleVisibilityChange(true);
    expect(engine.state).toBe('paused');
    expect(backend.resumeCalls).toBe(0);
  });

  it('pauses when the backend is interrupted', async () => {
    const { engine, backend, timer, wakeLocks } = await createHarness();
    await engine.start();

    backend.simulateState('interrupted');
    await flushAsync();

    expect(engine.state).toBe('paused');
    expect(timer.activeCount).toBe(0);
    expect(wakeLocks[0].releases).toBe(1);
  });

  it('reports status changes', async () => {
    const states: string[] = [];
    const { engine } = await createHarness({
      onStatus: (status) => states.push(status.state),
    });

    await engine.start();
    await engine.pause();
    await engine.resume();
    await engine.stop();

    expect(states).toEqual(['starting', 'running', 'paused', 'starting', 'running', 'stopped']);
  });

  it('reports an error when the backend cannot be created', async () => {
    const { engine } = await createHarness({
      backendFactory: async () => {
        throw new Error('no audio');
      },
    });

    await engine.start();

    expect(engine.state).toBe('error');
    expect(engine.error).toBe('no audio');
    expect(engine.getScheduler()).toBeNull();
  });

  it('reports an error when audio cannot be unlocked', async () => {
    const backend = new FakeAudioBackend();
    backend.unlock = async () => {
      throw new Error('gesture required');
    };
    const { engine } = await createHarness({
      backendFactory: async () => backend,
    });

    await engine.start();

    expect(engine.state).toBe('error');
    expect(engine.error).toBe('gesture required');
  });
});

describe('audio engine settings', () => {
  it('applies WPM, tone, and volume changes', async () => {
    const { engine, backend, timer } = await createHarness({
      startDelaySeconds: 0,
      lookAheadSeconds: 0.5,
    });
    await engine.start();
    expect(backend.scheduled).toHaveLength(1);

    engine.setWpm(20);
    engine.setToneHz(800);
    engine.setVolume(0.8);

    expect(engine.wpm).toBe(20);
    expect(engine.toneHz).toBe(800);
    expect(engine.volume).toBe(0.8);
    expect(backend.volume).toBe(0.8);

    backend.clock.advance(1);
    timer.tick();

    const scheduled = backend.scheduled;
    expect(scheduled).toHaveLength(2);
    expect(scheduled[1].wpm).toBe(20);
    expect(scheduled[1].toneHz).toBe(800);
    expect(scheduled[1].duration).toBeCloseTo(0.54, 12);
  });

  it('uses configured values at start', async () => {
    const { engine, backend } = await createHarness({
      wpm: 20,
      toneHz: 700,
      volume: 0.3,
    });
    await engine.start();
    expect(engine.wpm).toBe(20);
    expect(engine.toneHz).toBe(700);
    expect(engine.volume).toBe(0.3);
    expect(backend.volume).toBe(0.3);
    expect(backend.scheduled[0].wpm).toBe(20);
    expect(backend.scheduled[0].toneHz).toBe(700);
  });

  it('validates settings', async () => {
    const { engine } = await createHarness();
    expect(() => engine.setWpm(4)).toThrow(RangeError);
    expect(() => engine.setWpm(21)).toThrow(RangeError);
    expect(() => engine.setToneHz(1_001)).toThrow(RangeError);
    expect(() => engine.setVolume(2)).toThrow(RangeError);
  });

  it('works without a wake lock', async () => {
    const { engine } = await createHarness({
      wakeLockRequester: async () => null,
    });
    await engine.start();
    expect(engine.state).toBe('running');
    await engine.stop();
    expect(engine.state).toBe('stopped');
  });
});
