import { describe, expect, it } from 'vitest';
import {
  CharacterPcmCache,
  DEFAULT_AMPLITUDE,
  DEFAULT_RAMP_MS,
  assertToneHz,
  renderCharacter,
} from '../../src/lib/audio/synth';

const SAMPLE_RATE = 48_000;

function positiveZeroCrossings(pcm: Float32Array): number {
  let count = 0;
  let previous = pcm[0] ?? 0;
  for (let index = 1; index < pcm.length; index += 1) {
    const current = pcm[index];
    if (previous <= 0 && current > 0) {
      count += 1;
    }
    previous = current;
  }
  return count;
}

function rmsInRange(pcm: Float32Array, start: number, end: number): number {
  let sum = 0;
  for (let index = start; index < end; index += 1) {
    sum += pcm[index] * pcm[index];
  }
  return Math.sqrt(sum / Math.max(1, end - start));
}

function keyedUnits(
  pcm: Float32Array,
  unitCount: number,
  samplesPerUnit: number,
): boolean[] {
  return Array.from({ length: unitCount }, (_, unit) => {
    const start = unit * samplesPerUnit;
    const end = start + samplesPerUnit;
    return rmsInRange(pcm, start, end) > 0.08;
  });
}

describe('PCM synthesis', () => {
  it('renders the correct number of samples for a dot', () => {
    const pcm = renderCharacter({
      char: 'E',
      wpm: 12,
      toneHz: 600,
      sampleRate: SAMPLE_RATE,
    });
    expect(pcm).toBeInstanceOf(Float32Array);
    expect(pcm).toHaveLength(4_800);
  });

  it('renders the correct number of samples for a dash', () => {
    const pcm = renderCharacter({
      char: 'T',
      wpm: 12,
      toneHz: 600,
      sampleRate: SAMPLE_RATE,
    });
    expect(pcm).toHaveLength(14_400);
  });

  it('scales length with WPM', () => {
    const slow = renderCharacter({
      char: 'K',
      wpm: 12,
      toneHz: 600,
      sampleRate: SAMPLE_RATE,
    });
    const fast = renderCharacter({
      char: 'K',
      wpm: 20,
      toneHz: 600,
      sampleRate: SAMPLE_RATE,
    });
    expect(slow).toHaveLength(43_200);
    expect(fast).toHaveLength(25_920);
  });

  it('has a zero-valued envelope at both edges', () => {
    const pcm = renderCharacter({
      char: 'K',
      wpm: 12,
      toneHz: 600,
      sampleRate: SAMPLE_RATE,
    });
    expect(pcm[0]).toBeCloseTo(0, 12);
    expect(pcm[pcm.length - 1]).toBeCloseTo(0, 12);
    expect(Math.abs(pcm[1])).toBeLessThan(0.01);
  });

  it('produces audible energy', () => {
    const pcm = renderCharacter({
      char: 'K',
      wpm: 12,
      toneHz: 600,
      sampleRate: SAMPLE_RATE,
    });
    let sumSquares = 0;
    for (const sample of pcm) {
      sumSquares += sample * sample;
    }
    const rms = Math.sqrt(sumSquares / pcm.length);
    expect(rms).toBeGreaterThan(0.1);
    expect(rms).toBeLessThan(DEFAULT_AMPLITUDE);
    expect(Math.max(...pcm.map((sample) => Math.abs(sample)))).toBeLessThan(1);
  });

  it('renders approximately the requested tone', () => {
    const pcm600 = renderCharacter({
      char: 'T',
      wpm: 12,
      toneHz: 600,
      sampleRate: SAMPLE_RATE,
    });
    const pcm800 = renderCharacter({
      char: 'T',
      wpm: 12,
      toneHz: 800,
      sampleRate: SAMPLE_RATE,
    });
    expect(positiveZeroCrossings(pcm600)).toBeGreaterThanOrEqual(178);
    expect(positiveZeroCrossings(pcm600)).toBeLessThanOrEqual(182);
    expect(positiveZeroCrossings(pcm800)).toBeGreaterThanOrEqual(238);
    expect(positiveZeroCrossings(pcm800)).toBeLessThanOrEqual(242);
  });

  it('keys dots and dashes instead of rendering one long tone', () => {
    const key = renderCharacter({
      char: 'K',
      wpm: 12,
      toneHz: 600,
      sampleRate: SAMPLE_RATE,
    });
    // K = -.- : 3T tone, 1T gap, 1T tone, 1T gap, 3T tone.
    expect(keyedUnits(key, 9, 4_800)).toEqual([
      true,
      true,
      true,
      false,
      true,
      false,
      true,
      true,
      true,
    ]);
    expect(key.slice(3 * 4_800, 4 * 4_800).every((sample) => sample === 0)).toBe(
      true,
    );
    expect(key.slice(5 * 4_800, 6 * 4_800).every((sample) => sample === 0)).toBe(
      true,
    );
  });

  it('keys a single dot and a single dash as continuous elements', () => {
    const dot = renderCharacter({
      char: 'E',
      wpm: 12,
      toneHz: 600,
      sampleRate: SAMPLE_RATE,
    });
    const dash = renderCharacter({
      char: 'T',
      wpm: 12,
      toneHz: 600,
      sampleRate: SAMPLE_RATE,
    });
    expect(keyedUnits(dot, 1, 4_800)).toEqual([true]);
    expect(keyedUnits(dash, 3, 4_800)).toEqual([true, true, true]);
  });

  it('keys the equals character correctly', () => {
    const equals = renderCharacter({
      char: '=',
      wpm: 12,
      toneHz: 600,
      sampleRate: SAMPLE_RATE,
    });
    // = -...- : 3T on, 1T off, then four 1T dots separated by 1T gaps, then 3T on.
    expect(keyedUnits(equals, 13, 4_800)).toEqual([
      true,
      true,
      true,
      false,
      true,
      false,
      true,
      false,
      true,
      false,
      true,
      true,
      true,
    ]);
  });

  it('supports zero amplitude', () => {
    const pcm = renderCharacter({
      char: 'K',
      wpm: 12,
      toneHz: 600,
      sampleRate: SAMPLE_RATE,
      amplitude: 0,
    });
    expect(pcm.every((sample) => sample === 0)).toBe(true);
  });

  it('validates its inputs', () => {
    expect(() => assertToneHz(399)).toThrow(RangeError);
    expect(() => assertToneHz(1001)).toThrow(RangeError);
    expect(() => assertToneHz(600)).not.toThrow();
    expect(() =>
      renderCharacter({ char: 'K', wpm: 12, toneHz: 600, sampleRate: 0 }),
    ).toThrow(RangeError);
    expect(() =>
      renderCharacter({ char: 'K', wpm: 12, toneHz: 600, sampleRate: 44.1 }),
    ).toThrow(RangeError);
    expect(() =>
      renderCharacter({
        char: 'K',
        wpm: 12,
        toneHz: 600,
        sampleRate: SAMPLE_RATE,
        amplitude: 2,
      }),
    ).toThrow(RangeError);
    expect(() =>
      renderCharacter({
        char: 'K',
        wpm: 12,
        toneHz: 600,
        sampleRate: SAMPLE_RATE,
        rampMs: -1,
      }),
    ).toThrow(RangeError);
    expect(() =>
      renderCharacter({ char: '@', wpm: 12, toneHz: 600, sampleRate: SAMPLE_RATE }),
    ).toThrow(/Morse code/);
  });

  it('uses a short default ramp', () => {
    expect(DEFAULT_RAMP_MS).toBe(8);
    expect(DEFAULT_AMPLITUDE).toBe(0.8);
  });
});

describe('character PCM cache', () => {
  it('reuses identical buffers and keys by tone', () => {
    const cache = new CharacterPcmCache(SAMPLE_RATE);
    const first = cache.get('K', 12, 600);
    const second = cache.get('K', 12, 600);
    const third = cache.get('K', 12, 800);

    expect(first).toBe(second);
    expect(third).not.toBe(first);
    expect(cache.size).toBe(2);
  });

  it('clears', () => {
    const cache = new CharacterPcmCache(SAMPLE_RATE);
    cache.get('K', 12, 600);
    expect(cache.size).toBe(1);
    cache.clear();
    expect(cache.size).toBe(0);
  });

  it('validates the sample rate', () => {
    expect(() => new CharacterPcmCache(0)).toThrow(RangeError);
    expect(() => new CharacterPcmCache(48_000.5)).toThrow(RangeError);
  });
});
