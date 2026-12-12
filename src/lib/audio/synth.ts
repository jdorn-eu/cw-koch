import {
  TONE_AMPLITUDE,
  TONE_MAX_HZ,
  TONE_MIN_HZ,
  TONE_RAMP_MS,
} from '../config';
import { characterSegments, unitSeconds } from '../core/timing';

export const DEFAULT_AMPLITUDE = TONE_AMPLITUDE;
export const DEFAULT_RAMP_MS = TONE_RAMP_MS;

export interface RenderCharacterOptions {
  char: string;
  wpm: number;
  toneHz: number;
  sampleRate: number;
  amplitude?: number;
  rampMs?: number;
}

export function assertToneHz(toneHz: number): void {
  if (!Number.isFinite(toneHz) || toneHz < TONE_MIN_HZ || toneHz > TONE_MAX_HZ) {
    throw new RangeError(`Tone must be between ${TONE_MIN_HZ} and ${TONE_MAX_HZ} Hz.`);
  }
}

function assertSampleRate(sampleRate: number): void {
  if (!Number.isInteger(sampleRate) || sampleRate <= 0) {
    throw new RangeError('sampleRate must be a positive integer.');
  }
}

/**
 * Render one Morse character to mono PCM. The buffer contains only the
 * character's sound and intra-character gaps; it has no trailing silence.
 *
 * A raised-cosine attack/release prevents clicks at buffer boundaries.
 */
export function renderCharacter(options: RenderCharacterOptions): Float32Array {
  const {
    char,
    wpm,
    toneHz,
    sampleRate,
    amplitude = DEFAULT_AMPLITUDE,
    rampMs = DEFAULT_RAMP_MS,
  } = options;

  assertToneHz(toneHz);
  assertSampleRate(sampleRate);
  if (!Number.isFinite(amplitude) || amplitude < 0 || amplitude > 1) {
    throw new RangeError('amplitude must be between 0 and 1.');
  }
  if (!Number.isFinite(rampMs) || rampMs < 0) {
    throw new RangeError('rampMs must be a non-negative finite number.');
  }

  const segments = characterSegments(char);
  const totalUnits = segments.reduce((units, segment) => units + segment.units, 0);
  const unitSamples = unitSeconds(wpm) * sampleRate;
  const sampleCount = Math.max(1, Math.round(totalUnits * unitSamples));
  const pcm = new Float32Array(sampleCount);

  if (sampleCount <= 1 || amplitude === 0) {
    return pcm;
  }

  const angularStep = (2 * Math.PI * toneHz) / sampleRate;
  let cursorUnits = 0;

  for (const segment of segments) {
    const start = Math.round(cursorUnits * unitSamples);
    cursorUnits += segment.units;
    const end = Math.round(cursorUnits * unitSamples);

    if (!segment.on) {
      continue;
    }

    const sampleLength = Math.max(0, end - start);
    if (sampleLength === 0) {
      continue;
    }

    const rampSamples = Math.min(
      Math.max(0, Math.round((rampMs / 1000) * sampleRate)),
      Math.floor(sampleLength / 2),
    );

    for (let index = 0; index < sampleLength; index += 1) {
      let envelope = 1;
      if (rampSamples > 0) {
        if (index < rampSamples) {
          envelope = 0.5 - 0.5 * Math.cos((Math.PI * index) / rampSamples);
        } else {
          const fromEnd = sampleLength - 1 - index;
          if (fromEnd < rampSamples) {
            envelope = 0.5 - 0.5 * Math.cos((Math.PI * fromEnd) / rampSamples);
          }
        }
      }
      pcm[start + index] = Math.sin(angularStep * index) * envelope * amplitude;
    }
  }

  return pcm;
}

/**
 * Small per-character PCM cache. The key includes everything that changes the
 * waveform, so WPM/tone switching is safe without invalidation.
 */
export class CharacterPcmCache {
  private readonly cache = new Map<string, Float32Array>();
  readonly sampleRate: number;

  constructor(sampleRate: number) {
    assertSampleRate(sampleRate);
    this.sampleRate = sampleRate;
  }

  get(char: string, wpm: number, toneHz: number): Float32Array {
    const key = `${char}|${wpm}|${toneHz}`;
    const existing = this.cache.get(key);
    if (existing) {
      return existing;
    }
    const pcm = renderCharacter({ char, wpm, toneHz, sampleRate: this.sampleRate });
    this.cache.set(key, pcm);
    return pcm;
  }

  clear(): void {
    this.cache.clear();
  }

  get size(): number {
    return this.cache.size;
  }
}
