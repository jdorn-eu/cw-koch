import { describe, expect, it } from 'vitest';
import { PREF_STORAGE_KEY } from '../../src/lib/config';
import {
  PREFERENCES_VERSION,
  clearPreferences,
  createDefaultPreferences,
  loadPreferences,
  parsePreferences,
  sanitizePreferences,
  savePreferences,
  serializePreferences,
  type Preferences,
  type StorageLike,
} from '../../src/lib/core/prefs';

class MemoryStorage implements StorageLike {
  private readonly values = new Map<string, string>();

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }

  removeItem(key: string): void {
    this.values.delete(key);
  }

  has(key: string): boolean {
    return this.values.has(key);
  }

  raw(key: string): string | undefined {
    return this.values.get(key);
  }
}

const VALID: Preferences = {
  version: PREFERENCES_VERSION,
  orderId: 'koch',
  wpm: 15,
  toneHz: 700,
  kochStage: 5,
};

describe('preferences', () => {
  it('creates defaults', () => {
    expect(createDefaultPreferences()).toEqual({
      version: 2,
      orderId: 'koch',
      wpm: 12,
      toneHz: 650,
      kochStage: 1,
    });
  });

  it('returns defaults for null, empty, and corrupt data', () => {
    expect(parsePreferences(null)).toEqual(createDefaultPreferences());
    expect(parsePreferences('')).toEqual(createDefaultPreferences());
    expect(parsePreferences('{oops')).toEqual(createDefaultPreferences());
    expect(parsePreferences('null')).toEqual(createDefaultPreferences());
    expect(parsePreferences('[]')).toEqual(createDefaultPreferences());
  });

  it('parses a valid preference object', () => {
    expect(parsePreferences(JSON.stringify(VALID))).toEqual(VALID);
  });

  it('clamps numeric values', () => {
    const parsed = sanitizePreferences({
      ...VALID,
      wpm: 99,
      toneHz: 100,
      kochStage: 999,
    });
    expect(parsed.wpm).toBe(20);
    expect(parsed.toneHz).toBe(500);
    expect(parsed.kochStage).toBe(40);

    const low = sanitizePreferences({
      ...VALID,
      wpm: 1,
      toneHz: 5_000,
      kochStage: 0,
    });
    expect(low.wpm).toBe(12);
    expect(low.toneHz).toBe(800);
    expect(low.kochStage).toBe(1);
  });

  it('rounds integer preferences', () => {
    const parsed = sanitizePreferences({
      ...VALID,
      wpm: 12.6,
      toneHz: 624.9,
      kochStage: 5.6,
    });
    expect(parsed.wpm).toBe(13);
    expect(parsed.toneHz).toBe(600);
    expect(parsed.kochStage).toBe(6);
  });

  it('rejects an unknown schema version', () => {
    expect(parsePreferences(JSON.stringify({ ...VALID, version: 3 }))).toEqual(
      createDefaultPreferences(),
    );
    expect(parsePreferences(JSON.stringify({ ...VALID, version: undefined }))).toEqual(
      createDefaultPreferences(),
    );
  });

  it('resets the stage when the order changes but keeps other settings', () => {
    const parsed = sanitizePreferences({ ...VALID, orderId: 'someone-else' });
    expect(parsed).toEqual({ ...VALID, orderId: 'koch', kochStage: 1 });
  });

  it('accepts a stored order from an allowed list', () => {
    const options = {
      orderId: 'koch',
      allowedOrderIds: ['koch', 'm32'],
      stageCount: 40,
    };
    const parsed = sanitizePreferences(
      { ...VALID, orderId: 'm32', kochStage: 7 },
      options,
    );
    expect(parsed.orderId).toBe('m32');
    expect(parsed.kochStage).toBe(7);
  });

  it('supports alternate order options', () => {
    const options = { orderId: 'alt', stageCount: 10 };
    expect(
      sanitizePreferences(
        { ...VALID, orderId: 'alt', kochStage: 8, wpm: 20 },
        options,
      ),
    ).toEqual({
      version: 2,
      orderId: 'alt',
      wpm: 20,
      toneHz: 700,
      kochStage: 8,
    });

    expect(
      sanitizePreferences({ ...VALID, orderId: 'lcwo', kochStage: 8 }, options)
        .kochStage,
    ).toBe(1);
  });

  it('serializes and round-trips', () => {
    expect(parsePreferences(serializePreferences(VALID))).toEqual(VALID);
  });

  it('loads, saves, and clears through a storage adapter', () => {
    const storage = new MemoryStorage();
    expect(loadPreferences(storage)).toEqual(createDefaultPreferences());

    savePreferences(storage, VALID);
    expect(storage.raw(PREF_STORAGE_KEY)).toBe(JSON.stringify(VALID));
    expect(loadPreferences(storage)).toEqual(VALID);

    clearPreferences(storage);
    expect(storage.has(PREF_STORAGE_KEY)).toBe(false);
    expect(loadPreferences(storage)).toEqual(createDefaultPreferences());
  });

  it('returns defaults when storage throws', () => {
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
    expect(loadPreferences(storage)).toEqual(createDefaultPreferences());
  });

  it('ignores non-object inputs', () => {
    expect(sanitizePreferences(42)).toEqual(createDefaultPreferences());
    expect(sanitizePreferences('not-json')).toEqual(createDefaultPreferences());
  });
});
