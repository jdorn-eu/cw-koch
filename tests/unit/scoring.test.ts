import { describe, expect, it } from 'vitest';
import { ScoringSession } from '../../src/lib/core/scoring';

function score(
  expected: string,
  typed: string,
  options: { windowSize?: number } = {},
) {
  const session = new ScoringSession(options);
  session.addHeardMany(expected.split(''));
  for (const character of typed) {
    session.addTyped(character);
  }
  session.reconcile();
  return session.getStats();
}

describe('scoring', () => {
  it('scores an exact copy', () => {
    expect(score('ABCDE', 'ABCDE')).toEqual({
      heard: 5,
      typed: 5,
      correct: 5,
      wrong: 0,
      omitted: 0,
      score: 1,
      attemptAccuracy: 1,
    });
  });

  it('counts omitted characters against the score', () => {
    const stats = score('ABCDE', 'ABDE');
    expect(stats.correct).toBe(4);
    expect(stats.wrong).toBe(0);
    expect(stats.omitted).toBe(1);
    expect(stats.score).toBeCloseTo(0.8, 12);
    expect(stats.attemptAccuracy).toBe(1);
  });

  it('counts substitutions', () => {
    const stats = score('ABCDE', 'ABXDE');
    expect(stats.correct).toBe(4);
    expect(stats.wrong).toBe(1);
    expect(stats.omitted).toBe(0);
    expect(stats.score).toBeCloseTo(0.8, 12);
    expect(stats.attemptAccuracy).toBeCloseTo(0.8, 12);
  });

  it('partitions heard characters into the three buckets', () => {
    const stats = score('ABCDEFGHIJ', 'ABXDGH');
    expect(stats.correct + stats.wrong + stats.omitted).toBe(stats.heard);
    expect(stats.heard).toBe(10);
  });

  it('counts heard but untyped characters as omitted', () => {
    const stats = score('ABCDE', 'AB');
    expect(stats.correct).toBe(2);
    expect(stats.omitted).toBe(3);
    expect(stats.score).toBeCloseTo(0.4, 12);
  });

  it('resolves a skipped character when the next expected character arrives later', () => {
    const session = new ScoringSession();

    // The user hears up to P and types S before the app has added S to the
    // expected stream. At this instant S looks like a wrong attempt at P.
    session.addHeardMany(['2', 'P']);
    session.addTyped('2');
    session.addTyped('S');
    session.reconcile();
    expect(session.getStats()).toMatchObject({ correct: 1, wrong: 1, omitted: 0 });

    // Once the heard S (and the following characters) arrive, the next
    // reconcile must reinterpret P as omitted and S as correct.
    session.addHeardMany(['S', 'M', '0']);
    session.addTyped('M');
    session.addTyped('0');
    session.reconcile();
    expect(session.getStats()).toMatchObject({
      correct: 4,
      wrong: 0,
      omitted: 1,
    });
    expect(session.getOutcomes()).toEqual([
      { type: 'match', expectedIndex: 0, typedIndex: 0 },
      { type: 'omitted', expectedIndex: 1 },
      { type: 'match', expectedIndex: 2, typedIndex: 1 },
      { type: 'match', expectedIndex: 3, typedIndex: 2 },
      { type: 'match', expectedIndex: 4, typedIndex: 3 },
    ]);
  });

  it('improves when late typing resolves an omission', () => {
    const session = new ScoringSession();
    session.addHeardMany('ABCDE'.split(''));
    session.addTyped('A');
    session.addTyped('B');
    session.reconcile();
    expect(session.getStats().correct).toBe(2);
    expect(session.getStats().omitted).toBe(3);

    session.addTyped('C');
    session.addTyped('D');
    session.addTyped('E');
    session.reconcile();
    expect(session.getStats()).toMatchObject({
      correct: 5,
      wrong: 0,
      omitted: 0,
    });
  });

  it('detects when the final expected character was already transcribed', () => {
    const session = new ScoringSession();
    session.addHeardMany('ABCDE'.split(''));
    for (const character of 'ABDE') {
      session.addTyped(character);
    }
    session.reconcile();

    expect(session.isExpectedResolved(2)).toBe(false);
    expect(session.isExpectedResolved(4)).toBe(true);

    const incomplete = new ScoringSession();
    incomplete.addHeardMany('ABCDE'.split(''));
    for (const character of 'ABCD') {
      incomplete.addTyped(character);
    }
    incomplete.reconcile();
    expect(incomplete.isExpectedResolved(4)).toBe(false);

    const empty = new ScoringSession();
    expect(empty.isExpectedResolved(0)).toBe(false);
  });

  it('rejects input that would align to an old group', () => {
    const session = new ScoringSession();
    session.addHeardMany(['A', 'B', 'C', 'D', 'E']);

    expect(session.canAcceptTyped('A', 0)).toBe(true);
    expect(session.canAcceptTyped('A', 2)).toBe(false);
    expect(session.canAcceptTyped('C', 2)).toBe(true);
    expect(session.canAcceptTyped('E', 2)).toBe(true);
    expect(session.canAcceptTyped('C', 5)).toBe(false);
  });

  it('does not allow typing ahead', () => {
    const session = new ScoringSession();
    session.addHeard('A');
    expect(session.addTyped('A')).toBe(true);
    expect(session.addTyped('B')).toBe(false);
    expect(session.getStats().typed).toBe(1);

    session.addHeard('B');
    expect(session.addTyped('B')).toBe(true);
  });

  it('rejects typing before anything is heard', () => {
    const session = new ScoringSession();
    expect(session.addTyped('A')).toBe(false);
  });

  it('handles an empty session', () => {
    const session = new ScoringSession();
    session.reconcile();
    expect(session.getStats()).toEqual({
      heard: 0,
      typed: 0,
      correct: 0,
      wrong: 0,
      omitted: 0,
      score: 0,
      attemptAccuracy: 0,
    });
  });

  it('commits outcomes outside the open window', () => {
    const session = new ScoringSession({ windowSize: 3 });
    session.addHeardMany('ABCDEFGHIJ'.split(''));
    for (const character of 'ABCDEFGH') {
      session.addTyped(character);
    }
    session.reconcile();

    const stats = session.getStats();
    expect(stats.correct).toBe(8);
    expect(stats.omitted).toBe(2);
    expect(stats.heard).toBe(10);
    expect(session.getCommittedCount()).toBe(7);
    expect(session.getOpenOps().map((op) => op.expectedIndex)).toEqual([7, 8, 9]);
    expect(session.getOutcomes().map((op) => op.expectedIndex)).toEqual([
      0, 1, 2, 3, 4, 5, 6, 7, 8, 9,
    ]);

    session.addTyped('I');
    session.addTyped('J');
    session.reconcile();
    expect(session.getStats()).toMatchObject({ correct: 10, omitted: 0 });
  });

  it('never revises committed outcomes', () => {
    const session = new ScoringSession({ windowSize: 2 });
    session.addHeardMany('ABCDEFGHIJ'.split(''));
    session.reconcile();
    expect(session.getStats().omitted).toBe(10);

    // The first eight characters are committed as omitted. A late key can
    // only be aligned against the two open characters.
    session.addTyped('A');
    session.reconcile();
    const stats = session.getStats();
    expect(stats.correct).toBe(0);
    expect(stats.omitted).toBe(9);
    expect(stats.wrong).toBe(1);
  });

  it('exposes absolute open-op indexes', () => {
    const session = new ScoringSession();
    session.addHeardMany('ABCDE'.split(''));
    session.addTyped('A');
    session.addTyped('B');
    session.reconcile();

    expect(session.getOpenOps()).toEqual([
      { type: 'match', expectedIndex: 0, typedIndex: 0 },
      { type: 'match', expectedIndex: 1, typedIndex: 1 },
      { type: 'omitted', expectedIndex: 2 },
      { type: 'omitted', expectedIndex: 3 },
      { type: 'omitted', expectedIndex: 4 },
    ]);
  });

  it('finalizes and freezes the session', () => {
    const session = new ScoringSession();
    session.addHeardMany('ABCDE'.split(''));
    session.addTyped('A');
    session.addTyped('B');
    session.reconcile();
    session.finalize();

    expect(session.isFinalized).toBe(true);
    expect(session.getOpenOps()).toEqual([]);
    expect(session.getOutcomes()).toHaveLength(5);
    expect(session.getCommittedCount()).toBe(5);
    expect(session.getStats()).toMatchObject({
      correct: 2,
      omitted: 3,
      heard: 5,
    });
    expect(() => session.addHeard('F')).toThrow(/finalized/);
    expect(session.addTyped('C')).toBe(false);
    session.reconcile();
    expect(session.getStats().correct).toBe(2);
  });

  it('validates window size and character inputs', () => {
    expect(() => new ScoringSession({ windowSize: 0 })).toThrow(RangeError);
    expect(() => new ScoringSession({ windowSize: 1.5 })).toThrow(RangeError);
    const session = new ScoringSession();
    expect(() => session.addHeard('AB')).toThrow(/single/);
    expect(() => session.addTyped('AB')).toThrow(/single/);
  });
});
