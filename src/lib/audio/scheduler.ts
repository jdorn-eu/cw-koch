import { DEFAULT_PREFERENCES } from '../config';
import { GroupStream, type Rng } from '../core/stream';
import {
  assertWpm,
  characterDurationSeconds,
  gapAfterCharacter,
} from '../core/timing';
import { assertToneHz } from './synth';
import type { AudioClock, AudioOutput, ScheduledCharacter } from './types';

export interface SchedulerOptions {
  activeSet: readonly string[];
  clock: AudioClock;
  output: AudioOutput;
  rng?: Rng;
  wpm?: number;
  toneHz?: number;
  /** How far ahead to keep the audio graph scheduled. */
  lookAheadSeconds?: number;
  /** Silence before the first character, outside the stream. */
  startDelaySeconds?: number;
  /** How many scheduled events to retain for the UI. */
  maxHistory?: number;
  /** Stop generating after this many characters. */
  maxCharacters?: number;
}

/**
 * Rolling look-ahead scheduler. It generates characters lazily, schedules them
 * with exact 3T/7T gaps, and never builds an unbounded timeline.
 */
export class MorseScheduler {
  private readonly clock: AudioClock;
  private readonly output: AudioOutput;
  private readonly stream: GroupStream;
  private readonly lookAheadSeconds: number;
  private readonly startDelaySeconds: number;
  private readonly maxHistory: number;
  private readonly maxCharacters: number;

  private wpmValue: number;
  private toneHzValue: number;
  private nextStart = 0;
  private nextIndex = 0;
  private running = false;
  private scheduled: ScheduledCharacter[] = [];

  constructor(options: SchedulerOptions) {
    this.clock = options.clock;
    this.output = options.output;
    this.stream = new GroupStream(options.activeSet, options.rng);
    this.lookAheadSeconds = options.lookAheadSeconds ?? 1;
    this.startDelaySeconds = options.startDelaySeconds ?? 1;
    this.maxHistory = options.maxHistory ?? 500;
    this.maxCharacters = options.maxCharacters ?? Number.POSITIVE_INFINITY;
    this.wpmValue = options.wpm ?? DEFAULT_PREFERENCES.wpm;
    this.toneHzValue = options.toneHz ?? DEFAULT_PREFERENCES.toneHz;

    if (
      !Number.isFinite(this.lookAheadSeconds) ||
      this.lookAheadSeconds <= 0
    ) {
      throw new RangeError('lookAheadSeconds must be positive.');
    }
    if (
      !Number.isFinite(this.startDelaySeconds) ||
      this.startDelaySeconds < 0
    ) {
      throw new RangeError('startDelaySeconds must be non-negative.');
    }
    if (!Number.isInteger(this.maxHistory) || this.maxHistory < 1) {
      throw new RangeError('maxHistory must be a positive integer.');
    }
    if (
      this.maxCharacters !== Number.POSITIVE_INFINITY &&
      (!Number.isInteger(this.maxCharacters) || this.maxCharacters < 1)
    ) {
      throw new RangeError('maxCharacters must be a positive integer.');
    }

    assertWpm(this.wpmValue);
    assertToneHz(this.toneHzValue);
  }

  get isRunning(): boolean {
    return this.running;
  }

  get wpm(): number {
    return this.wpmValue;
  }

  get toneHz(): number {
    return this.toneHzValue;
  }

  get nextIndexValue(): number {
    return this.nextIndex;
  }

  /** Current audio-clock time. */
  now(): number {
    return this.clock.now();
  }

  start(): void {
    if (this.running) {
      return;
    }
    this.running = true;
    this.nextStart = this.clock.now() + this.startDelaySeconds;
    this.fill();
  }

  tick(): void {
    if (!this.running) {
      return;
    }
    this.fill();
  }

  stop(): void {
    if (!this.running) {
      return;
    }
    this.running = false;
    this.output.stop();
    this.scheduled = [];
  }

  setWpm(wpm: number): void {
    assertWpm(wpm);
    this.wpmValue = wpm;
  }

  setToneHz(toneHz: number): void {
    assertToneHz(toneHz);
    this.toneHzValue = toneHz;
  }

  /** Scheduled events, oldest first. Bounded by maxHistory. */
  getScheduled(): readonly ScheduledCharacter[] {
    return this.scheduled;
  }

  /** Last character that started at or before now, if still in history. */
  getCurrent(now = this.clock.now()): ScheduledCharacter | undefined {
    let current: ScheduledCharacter | undefined;
    for (const character of this.scheduled) {
      if (character.startTime > now) {
        break;
      }
      current = character;
    }
    return current;
  }

  private fill(): void {
    const now = this.clock.now();
    const horizon = now + this.lookAheadSeconds;

    // If the clock jumped (tab suspension, stalled timer), do not schedule
    // into the past. Continue from the next usable moment.
    if (this.nextStart < now) {
      this.nextStart = now + 0.02;
    }

    while (this.nextStart <= horizon && this.nextIndex < this.maxCharacters) {
      const streamCharacter = this.stream.nextCharacter();
      const duration = characterDurationSeconds(streamCharacter.char, this.wpmValue);
      const gapAfter = gapAfterCharacter(streamCharacter.indexInGroup, this.wpmValue);
      const scheduledCharacter: ScheduledCharacter = {
        index: this.nextIndex,
        char: streamCharacter.char,
        groupIndex: streamCharacter.groupIndex,
        indexInGroup: streamCharacter.indexInGroup,
        startTime: this.nextStart,
        duration,
        gapAfter,
        wpm: this.wpmValue,
        toneHz: this.toneHzValue,
      };

      this.output.schedule(scheduledCharacter);
      this.scheduled.push(scheduledCharacter);
      if (this.scheduled.length > this.maxHistory) {
        this.scheduled.shift();
      }

      this.nextStart += duration + gapAfter;
      this.nextIndex += 1;
    }
  }
}
