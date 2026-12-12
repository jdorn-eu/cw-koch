import { GROUP_SIZE, WPM_MAX, WPM_MIN } from '../config';
import { getMorseCode } from './morse';

export interface TimedCharacter {
  char: string;
  groupIndex: number;
  /** 0-based position inside the group. */
  indexInGroup: number;
  /** Absolute start time in seconds. */
  start: number;
  /** Sound duration in seconds, excluding any trailing gap. */
  duration: number;
  /** Silent gap after this character: 3T inside a group, 7T after it. */
  gapAfter: number;
}

export function assertWpm(wpm: number): void {
  if (!Number.isFinite(wpm) || wpm < WPM_MIN || wpm > WPM_MAX) {
    throw new RangeError(`WPM must be between ${WPM_MIN} and ${WPM_MAX}.`);
  }
}

/** PARIS base unit: 1.2 / wpm seconds. */
export function unitSeconds(wpm: number): number {
  assertWpm(wpm);
  return 1.2 / wpm;
}

export function dotSeconds(wpm: number): number {
  return unitSeconds(wpm);
}

export function dashSeconds(wpm: number): number {
  return 3 * unitSeconds(wpm);
}

export function interCharacterGapSeconds(wpm: number): number {
  return 3 * unitSeconds(wpm);
}

export function wordGapSeconds(wpm: number): number {
  return 7 * unitSeconds(wpm);
}

/** One keyed segment of a character: tone on, or silence. */
export interface MorseSegment {
  on: boolean;
  units: number;
}

/**
 * The character's keying segments in order. Every element except the last is
 * followed by a 1T gap; there is no trailing gap.
 */
export function characterSegments(character: string): MorseSegment[] {
  const code = getMorseCode(character);
  if (!code) {
    throw new Error(`No Morse code for character: ${character}`);
  }

  const segments: MorseSegment[] = [];
  for (let index = 0; index < code.length; index += 1) {
    segments.push({ on: true, units: code[index] === '-' ? 3 : 1 });
    if (index < code.length - 1) {
      segments.push({ on: false, units: 1 });
    }
  }
  return segments;
}

/** Sound duration of a character in dot units, excluding trailing gaps. */
export function characterDurationUnits(character: string): number {
  return characterSegments(character).reduce(
    (units, segment) => units + segment.units,
    0,
  );
}

export function characterDurationSeconds(character: string, wpm: number): number {
  return characterDurationUnits(character) * unitSeconds(wpm);
}

/**
 * Gap after a character. Indexes 0-3 are inside a group (3T); index 4 ends a
 * group (7T). This is the only place the 7T word gap is introduced.
 */
export function gapAfterCharacter(indexInGroup: number, wpm: number): number {
  if (
    !Number.isInteger(indexInGroup) ||
    indexInGroup < 0 ||
    indexInGroup >= GROUP_SIZE
  ) {
    throw new RangeError(`indexInGroup must be an integer from 0 to ${GROUP_SIZE - 1}.`);
  }
  return indexInGroup === GROUP_SIZE - 1
    ? wordGapSeconds(wpm)
    : interCharacterGapSeconds(wpm);
}

/**
 * Builds one group of exactly five characters. The returned times are
 * absolute; the final character's gapAfter is the 7T word gap leading into the
 * next group.
 */
export function buildGroupTimeline(
  group: readonly string[],
  wpm: number,
  startTime = 0,
  groupIndex = 0,
): TimedCharacter[] {
  if (group.length !== GROUP_SIZE) {
    throw new RangeError(`A group must contain exactly ${GROUP_SIZE} characters.`);
  }
  if (!Number.isFinite(startTime) || startTime < 0) {
    throw new RangeError('startTime must be a non-negative finite number.');
  }

  const timeline: TimedCharacter[] = [];
  let time = startTime;

  group.forEach((character, indexInGroup) => {
    const duration = characterDurationSeconds(character, wpm);
    const gapAfter = gapAfterCharacter(indexInGroup, wpm);
    timeline.push({
      char: character,
      groupIndex,
      indexInGroup,
      start: time,
      duration,
      gapAfter,
    });
    time += duration + gapAfter;
  });

  return timeline;
}

/** Builds a timeline over multiple groups, applying the 7T gap between them. */
export function buildStreamTimeline(
  groups: readonly (readonly string[])[],
  wpm: number,
  startTime = 0,
): TimedCharacter[] {
  const timeline: TimedCharacter[] = [];
  let time = startTime;

  groups.forEach((group, groupIndex) => {
    const groupTimeline = buildGroupTimeline(group, wpm, time, groupIndex);
    timeline.push(...groupTimeline);
    const last = groupTimeline[groupTimeline.length - 1];
    time = last.start + last.duration + last.gapAfter;
  });

  return timeline;
}
