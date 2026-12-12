import { describe, expect, it } from 'vitest';
import {
  KOCH_ORDER,
  ORDER_PRESETS,
  STAGE_COUNT,
} from '../../src/lib/config';
import {
  OrderValidationError,
  getActiveSet,
  getAddedCharacters,
  getStageCount,
  validateOrder,
} from '../../src/lib/core/koch';

describe('Koch order', () => {
  it('accepts the default order', () => {
    expect(() => validateOrder(KOCH_ORDER)).not.toThrow();
  });

  it('accepts every configured preset', () => {
    for (const order of Object.values(ORDER_PRESETS)) {
      expect(() => validateOrder(order)).not.toThrow();
    }
  });

  it('accepts any permutation of the fixed repertoire', () => {
    expect(() => validateOrder([...KOCH_ORDER].reverse())).not.toThrow();
  });

  it('rejects an order with the wrong length', () => {
    expect(() => validateOrder(KOCH_ORDER.slice(0, 40))).toThrow(OrderValidationError);
    expect(() => validateOrder([...KOCH_ORDER, 'A'])).toThrow(OrderValidationError);
  });

  it('rejects duplicates', () => {
    const order = [...KOCH_ORDER];
    order[0] = 'M';
    expect(() => validateOrder(order)).toThrow(/duplicate/i);
  });

  it('rejects characters outside the repertoire', () => {
    const order = [...KOCH_ORDER];
    order[0] = '@';
    expect(() => validateOrder(order)).toThrow(/outside the repertoire/i);
  });

  it('validates against a supplied repertoire', () => {
    expect(() => validateOrder(['A', 'B'], ['A', 'B'])).not.toThrow();
    expect(() => validateOrder(['A', 'B', 'C'], ['A', 'B'])).toThrow(/expected 2/i);
  });

  it('reports 40 stages', () => {
    expect(getStageCount(KOCH_ORDER)).toBe(40);
    expect(STAGE_COUNT).toBe(40);
  });

  it('defines stage 1 as E and L in the E13 order', () => {
    expect(getActiveSet(KOCH_ORDER, 1)).toEqual(['E', 'L']);
    expect(getAddedCharacters(KOCH_ORDER, 1)).toEqual(['E', 'L']);
  });

  it('adds one character per later stage', () => {
    expect(getActiveSet(KOCH_ORDER, 2)).toEqual(['E', 'L', 'V']);
    expect(getAddedCharacters(KOCH_ORDER, 2)).toEqual(['V']);
    expect(getActiveSet(KOCH_ORDER, 13)).toEqual(KOCH_ORDER.slice(0, 14));
    expect(getAddedCharacters(KOCH_ORDER, 13)).toEqual(['/']);
  });

  it('ends with all 41 characters at stage 40', () => {
    const active = getActiveSet(KOCH_ORDER, 40);
    expect(active).toHaveLength(41);
    expect(active).toEqual(KOCH_ORDER);
    expect(getAddedCharacters(KOCH_ORDER, 40)).toEqual(['?']);
  });

  it('rejects invalid stages', () => {
    for (const stage of [0, 1.5, 41, -1]) {
      expect(() => getActiveSet(KOCH_ORDER, stage)).toThrow(RangeError);
    }
  });

  it('derives stages from an alternate order', () => {
    const reversed = [...KOCH_ORDER].reverse();
    expect(() => validateOrder(reversed)).not.toThrow();
    expect(getActiveSet(reversed, 1)).toEqual(reversed.slice(0, 2));
    expect(getActiveSet(reversed, 40)).toEqual(reversed);
  });
});
