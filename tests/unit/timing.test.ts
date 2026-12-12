import { describe, expect, it } from 'vitest';
import {
  assertWpm,
  buildGroupTimeline,
  buildStreamTimeline,
  characterDurationSeconds,
  characterDurationUnits,
  characterSegments,
  dashSeconds,
  dotSeconds,
  gapAfterCharacter,
  interCharacterGapSeconds,
  unitSeconds,
  wordGapSeconds,
} from '../../src/lib/core/timing';

describe('timing', () => {
  it('uses the PARIS unit at 12 wpm', () => {
    expect(unitSeconds(12)).toBeCloseTo(0.1, 12);
    expect(dotSeconds(12)).toBeCloseTo(0.1, 12);
    expect(dashSeconds(12)).toBeCloseTo(0.3, 12);
    expect(interCharacterGapSeconds(12)).toBeCloseTo(0.3, 12);
    expect(wordGapSeconds(12)).toBeCloseTo(0.7, 12);
  });

  it('scales all timings with wpm', () => {
    expect(unitSeconds(20)).toBeCloseTo(0.06, 12);
    expect(characterDurationUnits('K')).toBe(9);
    expect(characterDurationSeconds('K', 12)).toBeCloseTo(0.9, 12);
    expect(characterDurationSeconds('K', 20)).toBeCloseTo(0.54, 12);
  });

  it('computes character durations in units', () => {
    expect(characterDurationUnits('E')).toBe(1);
    expect(characterDurationUnits('T')).toBe(3);
    expect(characterDurationUnits('H')).toBe(7);
    expect(characterDurationUnits('K')).toBe(9);
    expect(characterDurationUnits('=')).toBe(13);
  });

  it('splits characters into keyed tone and silence segments', () => {
    expect(characterSegments('E')).toEqual([{ on: true, units: 1 }]);
    expect(characterSegments('T')).toEqual([{ on: true, units: 3 }]);
    expect(characterSegments('K')).toEqual([
      { on: true, units: 3 },
      { on: false, units: 1 },
      { on: true, units: 1 },
      { on: false, units: 1 },
      { on: true, units: 3 },
    ]);
    expect(characterSegments('=')).toEqual([
      { on: true, units: 3 },
      { on: false, units: 1 },
      { on: true, units: 1 },
      { on: false, units: 1 },
      { on: true, units: 1 },
      { on: false, units: 1 },
      { on: true, units: 1 },
      { on: false, units: 1 },
      { on: true, units: 3 },
    ]);
    expect(characterSegments('K').reduce((sum, part) => sum + part.units, 0)).toBe(
      characterDurationUnits('K'),
    );
  });

  it('uses 3T inside groups and 7T after every fifth character', () => {
    for (let index = 0; index < 4; index += 1) {
      expect(gapAfterCharacter(index, 12)).toBeCloseTo(0.3, 12);
    }
    expect(gapAfterCharacter(4, 12)).toBeCloseTo(0.7, 12);
  });

  it('rejects invalid indexes, groups, and speeds', () => {
    expect(() => gapAfterCharacter(5, 12)).toThrow(RangeError);
    expect(() => gapAfterCharacter(-1, 12)).toThrow(RangeError);
    expect(() => gapAfterCharacter(1.5, 12)).toThrow(RangeError);
    expect(() => buildGroupTimeline(['K', 'M'], 12)).toThrow(RangeError);
    expect(() => buildGroupTimeline(['K', 'M', 'U', 'R', 'E'], 12, -1)).toThrow(
      RangeError,
    );
    for (const wpm of [11, 41, 0, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => assertWpm(wpm)).toThrow(RangeError);
    }
    expect(() => characterDurationSeconds('@', 12)).toThrow(/Morse code/);
  });

  it('builds an exact five-character group timeline', () => {
    const timeline = buildGroupTimeline(['K', 'M', 'U', 'R', 'E'], 12);
    expect(timeline.map((entry) => entry.char)).toEqual(['K', 'M', 'U', 'R', 'E']);
    expect(timeline.map((entry) => entry.indexInGroup)).toEqual([0, 1, 2, 3, 4]);
    const expectedStarts = [0, 1.2, 2.2, 3.2, 4.2];
    const expectedDurations = [0.9, 0.7, 0.7, 0.7, 0.1];
    const expectedGaps = [0.3, 0.3, 0.3, 0.3, 0.7];
    timeline.forEach((entry, index) => {
      expect(entry.start).toBeCloseTo(expectedStarts[index], 12);
      expect(entry.duration).toBeCloseTo(expectedDurations[index], 12);
      expect(entry.gapAfter).toBeCloseTo(expectedGaps[index], 12);
    });
  });

  it('starts the next group after the 7T word gap', () => {
    const timeline = buildStreamTimeline(
      [
        ['K', 'M', 'U', 'R', 'E'],
        ['S', 'N', 'A', 'P', 'T'],
      ],
      12,
    );
    expect(timeline).toHaveLength(10);
    expect(timeline[5].groupIndex).toBe(1);
    expect(timeline[5].indexInGroup).toBe(0);
    expect(timeline[5].start).toBeCloseTo(5.0, 12);
    for (let index = 0; index < 10; index += 1) {
      const expectedGap = index % 5 === 4 ? 0.7 : 0.3;
      expect(timeline[index].gapAfter).toBeCloseTo(expectedGap, 12);
    }
  });

  it('handles an empty stream', () => {
    expect(buildStreamTimeline([], 12)).toEqual([]);
  });
});
