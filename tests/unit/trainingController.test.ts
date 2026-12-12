import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  PREFERENCES_VERSION,
  loadPreferences,
  savePreferences,
  type StorageLike,
} from '../../src/lib/core/prefs';
import type { ScoringStats } from '../../src/lib/core/scoring';
import {
  SESSION_SNAPSHOT_VERSION,
  loadSessionSnapshot,
  saveSessionSnapshot,
  type SessionSnapshot,
} from '../../src/lib/core/sessionStore';
import { AudioEngine, type AudioEngineOptions, type EngineState, type EngineStatus } from '../../src/lib/audio/engine';
import type { ScheduledCharacter } from '../../src/lib/audio/types';
import { TrainingController } from '../../src/lib/state/training.svelte';

describe('training controller', () => {
  it('starts idle with the default stage and settings', () => {
    const controller = new TrainingController();
    expect(controller.phase).toBe('idle');
    expect(controller.previewCharacters).toEqual(['E', 'L']);
    expect(controller.displayGroups).toHaveLength(2);
    expect(controller.groupsHeard).toBe(0);
    expect(controller.durationSeconds).toBe(0);
    controller.dispose();
  });

  it('exposes the stage additions', () => {
    const controller = new TrainingController();
    expect(controller.stageAddedCharacters).toEqual(['E', 'L']);
    controller.setStage(2);
    expect(controller.stageAddedCharacters).toEqual(['V']);
    controller.setStage(40);
    expect(controller.stageAddedCharacters).toEqual(['?']);
    controller.dispose();
  });

  it('clamps settings', () => {
    const controller = new TrainingController();
    controller.setStage(0);
    expect(controller.stage).toBe(1);
    controller.setStage(999);
    expect(controller.stage).toBe(40);
    controller.setStage(2);
    expect(controller.previewCharacters).toEqual(['E', 'L', 'V']);

    controller.setWpm(1);
    expect(controller.wpm).toBe(12);
    controller.setWpm(99);
    expect(controller.wpm).toBe(20);
    controller.setWpm(12.6);
    expect(controller.wpm).toBe(13);

    controller.setToneHz(100);
    expect(controller.toneHz).toBe(500);
    controller.setToneHz(5000);
    expect(controller.toneHz).toBe(800);
    controller.setToneHz(622);
    expect(controller.toneHz).toBe(600);
    controller.dispose();
  });

  it('ignores non-finite settings', () => {
    const controller = new TrainingController();
    controller.setWpm(Number.NaN);
    controller.setToneHz(Number.POSITIVE_INFINITY);
    controller.setStage(Number.NaN);
    expect(controller.stage).toBe(1);
    expect(controller.wpm).toBe(12);
    expect(controller.toneHz).toBe(650);
    controller.dispose();
  });
});

class MemoryStorage implements StorageLike {
  readonly values = new Map<string, string>();

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }

  removeItem(key: string): void {
    this.values.delete(key);
  }
}

const GOOD_STATS: ScoringStats = {
  heard: 40,
  typed: 40,
  correct: 38,
  wrong: 2,
  omitted: 0,
  score: 0.95,
  attemptAccuracy: 0.95,
};

function snapshot(overrides: Partial<SessionSnapshot> = {}): SessionSnapshot {
  return {
    version: SESSION_SNAPSHOT_VERSION,
    orderId: 'lcwo',
    completed: false,
    stage: 1,
    wpm: 12,
    toneHz: 600,
    startedAt: 1_000,
    endedAt: 2_000,
    stats: GOOD_STATS,
    ...overrides,
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('training controller persistence', () => {
  it('loads preferences at construction', () => {
    const settings = new MemoryStorage();
    savePreferences(settings, {
      version: PREFERENCES_VERSION,
      orderId: 'lcwo',
      wpm: 18,
      toneHz: 700,
      kochStage: 5,
    });

    const controller = new TrainingController({
      settingsStorage: settings,
      sessionStorage: new MemoryStorage(),
    });
    expect(controller.stage).toBe(5);
    expect(controller.wpm).toBe(18);
    expect(controller.toneHz).toBe(700);
    controller.dispose();
  });

  it('selects a character order and saves it', () => {
    const settings = new MemoryStorage();
    const controller = new TrainingController({
      settingsStorage: settings,
      sessionStorage: null,
    });

    controller.setStage(5);
    controller.setOrder('m32');

    expect(controller.orderId).toBe('m32');
    expect(controller.stage).toBe(1);
    expect(controller.previewCharacters).toEqual(['T', 'E']);
    expect(controller.stageAddedCharacters).toEqual(['T', 'E']);

    controller.dispose();
    const loaded = loadPreferences(settings, {
      orderId: 'lcwo',
      allowedOrderIds: ['koch', 'lcwo', 'm32', 'adfgvx'],
      stageCount: 40,
    });
    expect(loaded.orderId).toBe('m32');
    expect(loaded.kochStage).toBe(1);
  });

  it('restores a session with its character order', () => {
    const session = new MemoryStorage();
    saveSessionSnapshot(session, snapshot({ orderId: 'm32', stage: 2 }));
    const controller = new TrainingController({
      settingsStorage: new MemoryStorage(),
      sessionStorage: session,
    });

    expect(controller.phase).toBe('stopped');
    expect(controller.orderId).toBe('m32');
    expect(controller.stage).toBe(2);
    expect(controller.previewCharacters).toEqual(['T', 'E', 'A']);
    controller.dispose();
  });

  it('saves preferences after a debounce', () => {
    vi.useFakeTimers();
    const settings = new MemoryStorage();
    const controller = new TrainingController({
      settingsStorage: settings,
      sessionStorage: null,
    });

    controller.setStage(4);
    controller.setWpm(20);
    controller.setToneHz(650);
    vi.advanceTimersByTime(250);

    const loaded = loadPreferences(settings, {
      orderId: 'koch',
      stageCount: 40,
    });
    expect(loaded.kochStage).toBe(4);
    expect(loaded.wpm).toBe(20);
    expect(loaded.toneHz).toBe(650);
    controller.dispose();
  });

  it('resets preferences', () => {
    const settings = new MemoryStorage();
    savePreferences(settings, {
      version: PREFERENCES_VERSION,
      orderId: 'lcwo',
      wpm: 20,
      toneHz: 800,
      kochStage: 10,
    });
    const controller = new TrainingController({
      settingsStorage: settings,
      sessionStorage: null,
    });
    controller.resetPreferences();
    expect(controller.stage).toBe(1);
    expect(controller.wpm).toBe(12);
    expect(controller.toneHz).toBe(650);

    const loaded = loadPreferences(settings, {
      orderId: 'koch',
      stageCount: 40,
    });
    expect(loaded.kochStage).toBe(1);
    expect(loaded.wpm).toBe(12);
    controller.dispose();
  });

  it('restores an interrupted session as a summary', () => {
    const settings = new MemoryStorage();
    const session = new MemoryStorage();
    saveSessionSnapshot(session, snapshot({ completed: false }));

    const controller = new TrainingController({
      settingsStorage: settings,
      sessionStorage: session,
      now: () => 3_000,
    });

    expect(controller.phase).toBe('stopped');
    expect(controller.recoveredSession).toBe('interrupted');
    expect(controller.stats).toEqual(GOOD_STATS);
    expect(controller.durationSeconds).toBe(1);
    controller.dispose();
  });

  it('restores a completed session as a summary', () => {
    const session = new MemoryStorage();
    saveSessionSnapshot(session, snapshot({ completed: true }));
    const controller = new TrainingController({
      settingsStorage: new MemoryStorage(),
      sessionStorage: session,
    });
    expect(controller.recoveredSession).toBe('completed');
    expect(controller.phase).toBe('stopped');
    controller.dispose();
  });

  it('clears the recovered summary on a new session', async () => {
    const session = new MemoryStorage();
    saveSessionSnapshot(session, snapshot());
    const controller = new TrainingController({
      settingsStorage: new MemoryStorage(),
      sessionStorage: session,
    });

    await controller.newSession();

    expect(controller.phase).toBe('idle');
    expect(controller.stats.heard).toBe(0);
    expect(controller.recoveredSession).toBeNull();
    expect(loadSessionSnapshot(session)).toBeNull();
    controller.dispose();
  });

  it('ignores and clears an empty snapshot', () => {
    const session = new MemoryStorage();
    saveSessionSnapshot(
      session,
      snapshot({
        stats: {
          heard: 0,
          typed: 0,
          correct: 0,
          wrong: 0,
          omitted: 0,
          score: 0,
          attemptAccuracy: 0,
        },
      }),
    );
    const controller = new TrainingController({
      settingsStorage: new MemoryStorage(),
      sessionStorage: session,
    });
    expect(controller.phase).toBe('idle');
    expect(loadSessionSnapshot(session)).toBeNull();
    controller.dispose();
  });

  it('resets a stage when the preference order differs', () => {
    const settings = new MemoryStorage();
    savePreferences(settings, {
      version: PREFERENCES_VERSION,
      orderId: 'another-order',
      wpm: 17,
      toneHz: 620,
      kochStage: 9,
    });
    const controller = new TrainingController({
      settingsStorage: settings,
      sessionStorage: null,
    });
    expect(controller.stage).toBe(1);
    expect(controller.wpm).toBe(17);
    controller.dispose();
  });
});

class FakeScheduler {
  currentTime = 0;

  constructor(readonly events: ScheduledCharacter[]) {}

  now(): number {
    return this.currentTime;
  }

  getScheduled(): ScheduledCharacter[] {
    return this.events;
  }

  getCurrent(now = this.currentTime): ScheduledCharacter | undefined {
    let current: ScheduledCharacter | undefined;
    for (const event of this.events) {
      if (event.startTime > now) {
        break;
      }
      current = event;
    }
    return current;
  }
}

class FakeEngine {
  state: EngineState = 'idle';
  readonly scheduler: FakeScheduler;
  private readonly onStatus: ((status: EngineStatus) => void) | undefined;

  constructor(options: AudioEngineOptions, events: ScheduledCharacter[]) {
    this.scheduler = new FakeScheduler(events);
    this.onStatus = options.onStatus;
  }

  async start(): Promise<void> {
    this.state = 'running';
    this.onStatus?.({ state: 'running' });
  }

  async pause(): Promise<void> {
    this.state = 'paused';
    this.onStatus?.({ state: 'paused' });
  }

  async restart(): Promise<void> {
    await this.start();
  }

  async stop(): Promise<void> {
    this.state = 'stopped';
    this.onStatus?.({ state: 'stopped' });
  }

  async close(): Promise<void> {
    this.state = 'closed';
    this.onStatus?.({ state: 'closed' });
  }

  getScheduler(): FakeScheduler {
    return this.scheduler;
  }
}

function makeEvents(lastChar = 'K'): ScheduledCharacter[] {
  return Array.from({ length: 60 }, (_, index) => ({
    index,
    char: index === 59 ? lastChar : 'K',
    groupIndex: Math.floor(index / 5),
    indexInGroup: index % 5,
    startTime: (index + 1) * 0.01,
    duration: 0.01,
    gapAfter: 0.03,
    wpm: 12,
    toneHz: 600,
  }));
}

describe('training controller round finishing window', () => {
  it('waits up to 10 seconds for remaining characters, then completes the round', async () => {
    vi.useFakeTimers();
    let nowValue = 0;
    const events = makeEvents();
    let fake: FakeEngine | null = null;
    const controller = new TrainingController({
      settingsStorage: null,
      sessionStorage: null,
      now: () => nowValue,
      engineFactory: (options) => {
        fake = new FakeEngine(options, events);
        return fake as unknown as AudioEngine;
      },
    });

    await controller.start();
    expect(controller.phase).toBe('running');

    nowValue = 2_000;
    fake!.scheduler.currentTime = 2;
    await vi.advanceTimersByTimeAsync(50);

    expect(controller.roundEnding).toBe(true);
    expect(controller.roundResultOpen).toBe(false);
    expect(controller.roundsCompleted).toBe(0);
    expect(controller.stats.heard).toBe(60);

    await vi.advanceTimersByTimeAsync(10_000);

    expect(controller.roundEnding).toBe(false);
    expect(controller.roundResultOpen).toBe(true);
    expect(controller.roundsCompleted).toBe(1);
    expect(controller.stats.omitted).toBe(60);
    controller.dispose();
  });

  it('completes the round once the final character is typed, despite older omissions', async () => {
    vi.useFakeTimers();
    let nowValue = 0;
    const events = makeEvents('?');
    let fake: FakeEngine | null = null;
    const controller = new TrainingController({
      settingsStorage: null,
      sessionStorage: null,
      now: () => nowValue,
      engineFactory: (options) => {
        fake = new FakeEngine(options, events);
        return fake as unknown as AudioEngine;
      },
    });

    await controller.start();

    for (const event of events) {
      if (event.index === 2) {
        continue;
      }
      const time = event.startTime + 0.016;
      nowValue = Math.round(time * 1000);
      fake!.scheduler.currentTime = time;
      controller.typeCharacter(event.char);
    }

    expect(controller.roundEnding).toBe(false);
    expect(controller.roundResultOpen).toBe(true);
    expect(controller.roundsCompleted).toBe(1);
    expect(controller.stats).toMatchObject({
      heard: 60,
      correct: 59,
      wrong: 0,
      omitted: 1,
    });
    controller.dispose();
  });

  it('completes the round immediately once all characters are typed', async () => {
    vi.useFakeTimers();
    let nowValue = 0;
    const events = makeEvents();
    let fake: FakeEngine | null = null;
    const controller = new TrainingController({
      settingsStorage: null,
      sessionStorage: null,
      now: () => nowValue,
      engineFactory: (options) => {
        fake = new FakeEngine(options, events);
        return fake as unknown as AudioEngine;
      },
    });

    await controller.start();

    for (const event of events) {
      const time = event.startTime + 0.016;
      nowValue = Math.round(time * 1000);
      fake!.scheduler.currentTime = time;
      controller.typeCharacter(event.char);
    }

    expect(controller.roundResultOpen).toBe(true);
    expect(controller.roundsCompleted).toBe(1);
    expect(controller.stats).toMatchObject({
      heard: 60,
      correct: 60,
      wrong: 0,
      omitted: 0,
      score: 1,
    });
    controller.dispose();
  });
});
