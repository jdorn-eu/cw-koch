import { describe, expect, it } from 'vitest';
import { GROUP_SIZE, REPERTOIRE } from '../../src/lib/config';
import {
  GroupStream,
  createSecureRng,
  createSeededRng,
  generateGroup,
  generateGroups,
  infiniteGroups,
  pickCharacter,
  validateActiveSet,
} from '../../src/lib/core/stream';

describe('stream generation', () => {
  it('rejects invalid active sets', () => {
    expect(() => validateActiveSet([])).toThrow(/empty/i);
    expect(() => validateActiveSet(['K', 'K'])).toThrow(/duplicate/i);
    expect(() => validateActiveSet(['K', '@'])).toThrow(/outside/i);
  });

  it('generates groups of exactly five active characters', () => {
    const active = ['K', 'M', 'U'];
    const group = generateGroup(active, createSeededRng(7));
    expect(group).toHaveLength(GROUP_SIZE);
    for (const character of group) {
      expect(active).toContain(character);
    }
  });

  it('exposes a bounded default random source', () => {
    const rng = createSecureRng();
    for (let index = 0; index < 1_000; index += 1) {
      const value = rng();
      expect(Number.isFinite(value)).toBe(true);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });

  it('is deterministic with a seeded RNG', () => {
    const first = generateGroups(['K', 'M', 'U'], 4, createSeededRng(42));
    const second = generateGroups(['K', 'M', 'U'], 4, createSeededRng(42));
    expect(first).toEqual(second);
  });

  it('validates group counts', () => {
    expect(generateGroups(['K', 'M'], 0, createSeededRng(1))).toEqual([]);
    expect(() => generateGroups(['K', 'M'], -1, createSeededRng(1))).toThrow(RangeError);
    expect(() => generateGroups(['K', 'M'], 1.5, createSeededRng(1))).toThrow(RangeError);
  });

  it('clamps RNG values and rejects non-finite values', () => {
    expect(pickCharacter(['K', 'M'], () => 0)).toBe('K');
    expect(pickCharacter(['K', 'M'], () => 1)).toBe('M');
    expect(pickCharacter(['K', 'M'], () => -1)).toBe('K');
    expect(() => pickCharacter(['K', 'M'], () => Number.NaN)).toThrow(/non-finite/);
    expect(() => generateGroup(['K', 'M'], () => Number.POSITIVE_INFINITY)).toThrow(
      /non-finite/,
    );
  });

  it('is uniform enough over many draws', () => {
    const active = ['K', 'M'];
    const rng = createSeededRng(1234);
    const counts = new Map<string, number>([
      ['K', 0],
      ['M', 0],
    ]);
    for (let index = 0; index < 20_000; index += 1) {
      const character = pickCharacter(active, rng);
      counts.set(character, (counts.get(character) ?? 0) + 1);
    }
    for (const character of active) {
      const count = counts.get(character) ?? 0;
      expect(count).toBeGreaterThan(9_400);
      expect(count).toBeLessThan(10_600);
    }
  });

  it('tracks group and in-group indexes', () => {
    const stream = new GroupStream(['K', 'M', 'U'], createSeededRng(3));
    const firstFive = Array.from({ length: 5 }, () => stream.nextCharacter());
    for (const entry of firstFive) {
      expect(entry.char).toMatch(/^[KMU]$/);
    }
    expect(firstFive.map((entry) => entry.groupIndex)).toEqual([0, 0, 0, 0, 0]);
    expect(firstFive.map((entry) => entry.indexInGroup)).toEqual([0, 1, 2, 3, 4]);
    const sixth = stream.nextCharacter();
    expect(sixth.groupIndex).toBe(1);
    expect(sixth.indexInGroup).toBe(0);
    expect(sixth.char).toMatch(/^[KMU]$/);
  });

  it('yields infinite groups lazily', () => {
    const groups = infiniteGroups(['K', 'M'], createSeededRng(9));
    const first = groups.next().value;
    const second = groups.next().value;
    expect(first).toHaveLength(5);
    expect(second).toHaveLength(5);
    expect(first).not.toBe(second);
    expect(REPERTOIRE).toContain(first[0]);
  });
});
