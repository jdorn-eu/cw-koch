import { describe, expect, it } from 'vitest';
import { REPERTOIRE } from '../../src/lib/config';
import {
  MORSE_CODES,
  getMorseCode,
  hasMorseCode,
  normalizeCharacter,
} from '../../src/lib/core/morse';

describe('morse table', () => {
  it('covers every repertoire character exactly', () => {
    expect(Object.keys(MORSE_CODES)).toHaveLength(41);
    for (const character of REPERTOIRE) {
      expect(hasMorseCode(character)).toBe(true);
      expect(getMorseCode(character)).toMatch(/^[.-]+$/);
    }
  });

  it('contains no characters outside the repertoire', () => {
    const repertoire = new Set(REPERTOIRE);
    for (const character of Object.keys(MORSE_CODES)) {
      expect(repertoire.has(character)).toBe(true);
    }
  });

  it('uses the standard codes', () => {
    expect(getMorseCode('K')).toBe('-.-');
    expect(getMorseCode('M')).toBe('--');
    expect(getMorseCode('H')).toBe('....');
    expect(getMorseCode('=')).toBe('-...-');
    expect(getMorseCode('.')).toBe('.-.-.-');
    expect(getMorseCode(',')).toBe('--..--');
    expect(getMorseCode('/')).toBe('-..-.');
    expect(getMorseCode('?')).toBe('..--..');
    expect(getMorseCode('0')).toBe('-----');
  });

  it('normalizes lowercase input', () => {
    expect(normalizeCharacter('k')).toBe('K');
    expect(getMorseCode('m')).toBe('--');
    expect(getMorseCode('h')).toBe('....');
  });

  it('returns undefined for unsupported characters', () => {
    expect(getMorseCode('@')).toBeUndefined();
    expect(hasMorseCode('@')).toBe(false);
  });
});
