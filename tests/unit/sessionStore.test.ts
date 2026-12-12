import { describe, expect, it } from 'vitest';
import type { ScoringStats } from '../../src/lib/core/scoring';
import {
  clearSessionSnapshot,
  loadSessionSnapshot,
  parseSessionSnapshot,
  SESSION_SNAPSHOT_VERSION,
  saveSessionSnapshot,
  type SessionSnapshot,
} from '../../src/lib/core/sessionStore';
import type { StorageLike } from '../../src/lib/core/prefs';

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

const STATS: ScoringStats = {
  heard: 10,
  typed: 8,
  correct: 6,
  wrong: 1,
  omitted: 3,
  score: 0.6,
  attemptAccuracy: 6 / 7,
};

function snapshot(overrides: Partial<SessionSnapshot> = {}): SessionSnapshot {
  return {
    version: SESSION_SNAPSHOT_VERSION,
    orderId: 'koch',
    completed: false,
    stage: 3,
    wpm: 15,
    toneHz: 700,
    startedAt: 1_000,
    endedAt: 2_000,
    stats: STATS,
    ...overrides,
  };
}

describe('session store', () => {
  it('round-trips a snapshot', () => {
    const storage = new MemoryStorage();
    expect(saveSessionSnapshot(storage, snapshot())).toBe(true);
    const loaded = loadSessionSnapshot(storage);
    expect(loaded).toEqual(snapshot());
  });

  it('recomputes derived stats', () => {
    const parsed = parseSessionSnapshot(
      JSON.stringify(
        snapshot({
          stats: {
            ...STATS,
            score: 0.999,
            attemptAccuracy: 0.999,
          },
        }),
      ),
    );
    expect(parsed).not.toBeNull();
    expect(parsed?.stats.score).toBeCloseTo(0.6, 12);
    expect(parsed?.stats.attemptAccuracy).toBeCloseTo(6 / 7, 12);
  });

  it('accepts a snapshot order from an allowed list', () => {
    const parsed = parseSessionSnapshot(
      JSON.stringify(snapshot({ orderId: 'm32' })),
      { allowedOrderIds: ['lcwo', 'm32'] },
    );
    expect(parsed?.orderId).toBe('m32');
  });

  it('clamps settings into range', () => {
    const parsed = parseSessionSnapshot(
      JSON.stringify(
        snapshot({
          stage: 99,
          wpm: 99,
          toneHz: 100,
        }),
      ),
    );
    expect(parsed?.stage).toBe(40);
    expect(parsed?.wpm).toBe(20);
    expect(parsed?.toneHz).toBe(500);
  });

  it('rejects malformed or incompatible snapshots', () => {
    expect(parseSessionSnapshot(null)).toBeNull();
    expect(parseSessionSnapshot('')).toBeNull();
    expect(parseSessionSnapshot('{oops')).toBeNull();
    expect(parseSessionSnapshot(JSON.stringify(snapshot({ version: 3 as never })))).toBeNull();
    expect(parseSessionSnapshot(JSON.stringify(snapshot({ orderId: 'other' })))).toBeNull();
    expect(parseSessionSnapshot(JSON.stringify(snapshot({ completed: 'yes' as never })))).toBeNull();
    expect(parseSessionSnapshot(JSON.stringify(snapshot({ stage: 0 })))?.stage).toBe(1);
  });

  it('clamps an end time before the start time', () => {
    const parsed = parseSessionSnapshot(
      JSON.stringify(snapshot({ startedAt: 5_000, endedAt: 1_000 })),
    );
    expect(parsed?.startedAt).toBe(5_000);
    expect(parsed?.endedAt).toBe(5_000);
  });

  it('handles unavailable storage', () => {
    const storage: StorageLike = {
      getItem() {
        throw new Error('blocked');
      },
      setItem() {
        throw new Error('blocked');
      },
      removeItem() {
        throw new Error('blocked');
      },
    };
    expect(loadSessionSnapshot(storage)).toBeNull();
    expect(saveSessionSnapshot(storage, snapshot())).toBe(false);
    expect(() => clearSessionSnapshot(storage)).not.toThrow();
  });

  it('clears a snapshot', () => {
    const storage = new MemoryStorage();
    saveSessionSnapshot(storage, snapshot());
    clearSessionSnapshot(storage);
    expect(loadSessionSnapshot(storage)).toBeNull();
  });
});
