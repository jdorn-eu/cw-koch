import { describe, expect, it } from 'vitest';
import { FakeAudioOutput, FakeClock } from '../../src/lib/audio/fake';
import { MorseScheduler } from '../../src/lib/audio/scheduler';

function createScheduler(options: {
  clock?: FakeClock;
  output?: FakeAudioOutput;
  wpm?: number;
  toneHz?: number;
  lookAheadSeconds?: number;
  startDelaySeconds?: number;
  maxHistory?: number;
  maxCharacters?: number;
} = {}) {
  const clock = options.clock ?? new FakeClock();
  const output = options.output ?? new FakeAudioOutput();
  const scheduler = new MorseScheduler({
    activeSet: ['K'],
    rng: () => 0,
    clock,
    output,
    wpm: options.wpm,
    toneHz: options.toneHz,
    lookAheadSeconds: options.lookAheadSeconds,
    startDelaySeconds: options.startDelaySeconds,
    maxHistory: options.maxHistory,
    maxCharacters: options.maxCharacters,
  });
  return { clock, output, scheduler };
}

describe('Morse scheduler', () => {
  it('schedules ahead with 3T gaps and a 7T gap after every fifth character', () => {
    const { scheduler } = createScheduler({
      startDelaySeconds: 0.5,
      lookAheadSeconds: 10,
    });
    scheduler.start();

    const scheduled = scheduler.getScheduled();
    expect(scheduled).toHaveLength(8);
    const expectedStarts = [0.5, 1.7, 2.9, 4.1, 5.3, 6.9];
    scheduled.slice(0, 6).forEach((entry, index) => {
      expect(entry.startTime).toBeCloseTo(expectedStarts[index], 12);
    });
    expect(scheduled.slice(0, 6).map((entry) => entry.gapAfter)).toEqual([
      0.3,
      0.3,
      0.3,
      0.3,
      0.7,
      0.3,
    ]);
    expect(scheduled.slice(0, 6).map((entry) => entry.groupIndex)).toEqual([
      0,
      0,
      0,
      0,
      0,
      1,
    ]);
    scheduled.forEach((entry) => {
      expect(entry.duration).toBeCloseTo(0.9, 12);
    });
    expect(scheduled.every((entry) => entry.char === 'K')).toBe(true);
    expect(scheduled.every((entry) => entry.wpm === 12)).toBe(true);
    expect(scheduled.every((entry) => entry.toneHz === 650)).toBe(true);
  });

  it('does not duplicate events across ticks', () => {
    const { clock, scheduler } = createScheduler({
      startDelaySeconds: 0.5,
      lookAheadSeconds: 3,
    });
    scheduler.start();
    expect(scheduler.getScheduled()).toHaveLength(3);

    clock.advance(2);
    scheduler.tick();
    expect(scheduler.getScheduled()).toHaveLength(4);

    clock.advance(2);
    scheduler.tick();
    const indexes = scheduler.getScheduled().map((entry) => entry.index);
    expect(indexes).toEqual([0, 1, 2, 3, 4, 5]);
    expect(new Set(indexes).size).toBe(indexes.length);
  });

  it('is idempotent when started twice', () => {
    const { scheduler } = createScheduler({ lookAheadSeconds: 10 });
    scheduler.start();
    const count = scheduler.getScheduled().length;
    scheduler.start();
    expect(scheduler.getScheduled()).toHaveLength(count);
  });

  it('does not schedule before start or after stop', () => {
    const { clock, output, scheduler } = createScheduler();
    scheduler.tick();
    expect(scheduler.getScheduled()).toHaveLength(0);

    scheduler.start();
    const count = scheduler.getScheduled().length;
    scheduler.stop();
    expect(scheduler.isRunning).toBe(false);
    expect(output.stopCalls).toBe(1);
    expect(scheduler.getScheduled()).toHaveLength(0);

    clock.advance(10);
    scheduler.tick();
    expect(scheduler.getScheduled()).toHaveLength(0);
    expect(output.scheduled.length).toBe(count);
  });

  it('applies WPM changes at the next character', () => {
    const { clock, scheduler } = createScheduler({
      startDelaySeconds: 0,
      lookAheadSeconds: 0.5,
    });
    scheduler.start();
    expect(scheduler.getScheduled()).toHaveLength(1);

    scheduler.setWpm(20);
    clock.advance(1);
    scheduler.tick();

    const scheduled = scheduler.getScheduled();
    expect(scheduled).toHaveLength(2);
    expect(scheduled[1].wpm).toBe(20);
    expect(scheduled[1].duration).toBeCloseTo(0.54, 12);
  });

  it('applies tone changes at the next character', () => {
    const { clock, scheduler } = createScheduler({
      startDelaySeconds: 0,
      lookAheadSeconds: 0.5,
    });
    scheduler.start();
    scheduler.setToneHz(800);
    clock.advance(1);
    scheduler.tick();

    const scheduled = scheduler.getScheduled();
    expect(scheduled[0].toneHz).toBe(650);
    expect(scheduled[1].toneHz).toBe(800);
  });

  it('does not schedule into the past after a clock jump', () => {
    const { clock, scheduler } = createScheduler({
      startDelaySeconds: 0,
      lookAheadSeconds: 0.5,
    });
    scheduler.start();
    clock.set(10);
    scheduler.tick();

    const scheduled = scheduler.getScheduled();
    const last = scheduled[scheduled.length - 1];
    expect(last.startTime).toBeGreaterThanOrEqual(10);
    expect(last.startTime).toBeLessThanOrEqual(10.5);
  });

  it('reports the current character', () => {
    const { clock, scheduler } = createScheduler({
      startDelaySeconds: 0.5,
      lookAheadSeconds: 10,
    });
    scheduler.start();
    expect(scheduler.getCurrent(0)).toBeUndefined();
    expect(scheduler.getCurrent(0.6)?.startTime).toBe(0.5);
    expect(scheduler.getCurrent(1.7)?.startTime).toBe(1.7);
    clock.advance(3);
    expect(scheduler.getCurrent()?.startTime).toBeCloseTo(2.9, 12);
  });

  it('stops generating at maxCharacters', () => {
    const { clock, output, scheduler } = createScheduler({
      startDelaySeconds: 0,
      lookAheadSeconds: 100,
      maxCharacters: 3,
    });
    scheduler.start();
    expect(scheduler.getScheduled()).toHaveLength(3);
    clock.advance(100);
    scheduler.tick();
    expect(scheduler.getScheduled()).toHaveLength(3);
    expect(output.scheduled).toHaveLength(3);
  });

  it('bounds the history', () => {
    const { scheduler } = createScheduler({
      startDelaySeconds: 0,
      lookAheadSeconds: 100,
      maxHistory: 5,
    });
    scheduler.start();
    expect(scheduler.getScheduled()).toHaveLength(5);
    expect(scheduler.nextIndexValue).toBeGreaterThan(5);
  });

  it('validates options and setters', () => {
    expect(() =>
      createScheduler({ wpm: 11, lookAheadSeconds: 1 }),
    ).toThrow(RangeError);
    expect(() =>
      createScheduler({ toneHz: 399, lookAheadSeconds: 1 }),
    ).toThrow(RangeError);
    expect(() =>
      createScheduler({ lookAheadSeconds: 0 }),
    ).toThrow(RangeError);
    expect(() =>
      createScheduler({ startDelaySeconds: -1 }),
    ).toThrow(RangeError);
    expect(() => createScheduler({ maxHistory: 0 })).toThrow(RangeError);

    const { scheduler } = createScheduler();
    expect(() => scheduler.setWpm(21)).toThrow(RangeError);
    expect(() => scheduler.setToneHz(1_001)).toThrow(RangeError);
  });
});

describe('fake clock and output', () => {
  it('advances and sets time', () => {
    const clock = new FakeClock(1);
    expect(clock.now()).toBe(1);
    clock.advance(0.5);
    expect(clock.now()).toBe(1.5);
    clock.set(3);
    expect(clock.now()).toBe(3);
    expect(() => clock.advance(-1)).toThrow(RangeError);
    expect(() => clock.set(Number.NaN)).toThrow(RangeError);
  });

  it('records scheduled events and stop calls', () => {
    const output = new FakeAudioOutput();
    expect(output.stopCalls).toBe(0);
    output.stop();
    expect(output.stopCalls).toBe(1);
    output.reset();
    expect(output.stopCalls).toBe(0);
    expect(output.scheduled).toEqual([]);
  });
});
