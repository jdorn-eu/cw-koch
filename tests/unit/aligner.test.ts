import { describe, expect, it } from 'vitest';
import { align, summarizeOps } from '../../src/lib/core/aligner';

describe('aligner', () => {
  it('aligns an exact match', () => {
    const result = align(['A', 'B'], ['A', 'B']);
    expect(result.ops).toEqual([
      { type: 'match', expectedIndex: 0, typedIndex: 0 },
      { type: 'match', expectedIndex: 1, typedIndex: 1 },
    ]);
    expect(result).toMatchObject({
      correct: 2,
      wrong: 0,
      omitted: 0,
      expectedCount: 2,
      typedCount: 2,
    });
  });

  it('aligns substitutions', () => {
    const result = align(['A', 'X'], ['A', 'B']);
    expect(result.ops).toEqual([
      { type: 'match', expectedIndex: 0, typedIndex: 0 },
      { type: 'wrong', expectedIndex: 1, typedIndex: 1 },
    ]);
    expect(result.correct).toBe(1);
    expect(result.wrong).toBe(1);
    expect(result.omitted).toBe(0);
  });

  it('aligns an omitted middle character', () => {
    const result = align(['A', 'C'], ['A', 'B', 'C']);
    expect(result.ops).toEqual([
      { type: 'match', expectedIndex: 0, typedIndex: 0 },
      { type: 'omitted', expectedIndex: 1 },
      { type: 'match', expectedIndex: 2, typedIndex: 1 },
    ]);
    expect(result.correct).toBe(2);
    expect(result.omitted).toBe(1);
  });

  it('aligns an omitted trailing character', () => {
    const result = align(['A'], ['A', 'B']);
    expect(result.ops).toEqual([
      { type: 'match', expectedIndex: 0, typedIndex: 0 },
      { type: 'omitted', expectedIndex: 1 },
    ]);
    expect(result.omitted).toBe(1);
  });

  it('aligns multiple omissions', () => {
    const result = align(['A', 'D'], ['A', 'B', 'C', 'D']);
    expect(result.ops).toEqual([
      { type: 'match', expectedIndex: 0, typedIndex: 0 },
      { type: 'omitted', expectedIndex: 1 },
      { type: 'omitted', expectedIndex: 2 },
      { type: 'match', expectedIndex: 3, typedIndex: 1 },
    ]);
    expect(result.correct).toBe(2);
    expect(result.omitted).toBe(2);
  });

  it('marks all expected characters omitted when nothing was typed', () => {
    const result = align([], ['A', 'B', 'C']);
    expect(result.ops).toEqual([
      { type: 'omitted', expectedIndex: 0 },
      { type: 'omitted', expectedIndex: 1 },
      { type: 'omitted', expectedIndex: 2 },
    ]);
    expect(result).toMatchObject({ correct: 0, wrong: 0, omitted: 3 });
  });

  it('handles an empty pair', () => {
    const result = align([], []);
    expect(result.ops).toEqual([]);
    expect(result).toMatchObject({ correct: 0, wrong: 0, omitted: 0 });
  });

  it('rejects a typed stream longer than expected', () => {
    expect(() => align(['A', 'B'], ['A'])).toThrow(/longer/);
  });

  it('prefers the earliest expected character on ties', () => {
    const result = align(['X'], ['A', 'B']);
    expect(result.ops).toEqual([
      { type: 'wrong', expectedIndex: 0, typedIndex: 0 },
      { type: 'omitted', expectedIndex: 1 },
    ]);
  });

  it('omits a skipped character instead of matching the next one to it', () => {
    // Heard 2 P S M 0, typed 2 S M 0: P was skipped, S should be correct.
    const result = align(['2', 'S', 'M', '0'], ['2', 'P', 'S', 'M', '0']);
    expect(result.ops).toEqual([
      { type: 'match', expectedIndex: 0, typedIndex: 0 },
      { type: 'omitted', expectedIndex: 1 },
      { type: 'match', expectedIndex: 2, typedIndex: 1 },
      { type: 'match', expectedIndex: 3, typedIndex: 2 },
      { type: 'match', expectedIndex: 4, typedIndex: 3 },
    ]);
    expect(result).toMatchObject({ correct: 4, wrong: 0, omitted: 1 });
  });

  it('prefers matching the earliest of repeated characters', () => {
    const result = align(['A'], ['A', 'A']);
    expect(result.ops).toEqual([
      { type: 'match', expectedIndex: 0, typedIndex: 0 },
      { type: 'omitted', expectedIndex: 1 },
    ]);
  });

  it('summarizes operations', () => {
    expect(
      summarizeOps([
        { type: 'match', expectedIndex: 0, typedIndex: 0 },
        { type: 'wrong', expectedIndex: 1, typedIndex: 1 },
        { type: 'omitted', expectedIndex: 2 },
      ]),
    ).toEqual({ correct: 1, wrong: 1, omitted: 1 });
  });
});
