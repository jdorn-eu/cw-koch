import { describe, expect, it } from 'vitest';
import type { ScheduledCharacter } from '../../src/lib/audio/types';
import type { AlignmentOp } from '../../src/lib/core/aligner';
import { buildGroupViews } from '../../src/lib/ui/groupView';

function event(index: number, char = 'K'): ScheduledCharacter {
  return {
    index,
    char,
    groupIndex: Math.floor(index / 5),
    indexInGroup: index % 5,
    startTime: index,
    duration: 1,
    gapAfter: 0.3,
    wpm: 12,
    toneHz: 600,
  };
}

function scheduled(count: number): ScheduledCharacter[] {
  return Array.from({ length: count }, (_, index) => event(index));
}

describe('group view', () => {
  it('returns two empty cards without scheduled characters', () => {
    const groups = buildGroupViews({
      scheduled: [],
      outcomes: [],
      currentGroupIndex: -1,
    });
    expect(groups.map((group) => group.groupIndex)).toEqual([-1, 0]);
    expect(groups[1].current).toBe(true);
    expect(groups[1].slots).toHaveLength(5);
  });

  it('builds five slots per group and hides pending expected characters', () => {
    const groups = buildGroupViews({
      scheduled: scheduled(5),
      outcomes: [],
      currentGroupIndex: 0,
    });
    expect(groups).toHaveLength(2);
    expect(groups.map((group) => group.groupIndex)).toEqual([-1, 0]);
    const first = groups[1];
    expect(first.current).toBe(true);
    expect(first.slots).toHaveLength(5);
    for (const slot of first.slots) {
      expect(slot.status).toBe('pending');
      expect(slot.revealed).toBe(false);
      expect(slot.char).toBe('K');
    }
  });

  it('reveals expected characters only for correct and wrong outcomes', () => {
    const outcomes: AlignmentOp[] = [
      { type: 'match', expectedIndex: 0, typedIndex: 0 },
      { type: 'wrong', expectedIndex: 1, typedIndex: 1 },
      { type: 'omitted', expectedIndex: 2 },
    ];
    const groups = buildGroupViews({
      scheduled: scheduled(5),
      outcomes,
      currentGroupIndex: 0,
    });
    const first = groups.find((group) => group.groupIndex === 0);
    expect(first?.slots[0]).toMatchObject({
      status: 'correct',
      revealed: true,
    });
    expect(first?.slots[1]).toMatchObject({
      status: 'wrong',
      revealed: true,
    });
    expect(first?.slots[2]).toMatchObject({
      status: 'pending',
      revealed: false,
    });
  });

  it('pads partial groups to five slots', () => {
    const groups = buildGroupViews({
      scheduled: scheduled(2),
      outcomes: [],
      currentGroupIndex: 0,
    });
    const first = groups.find((group) => group.groupIndex === 0);
    expect(first?.slots).toHaveLength(5);
    expect(first?.slots[2].char).toBe('');
    expect(first?.slots[2].status).toBe('pending');
  });

  it('places a partially available group into the correct slot positions', () => {
    const partial = [event(7), event(8), event(9)];
    const groups = buildGroupViews({
      scheduled: partial,
      outcomes: [],
      currentGroupIndex: 1,
      groupWindow: 2,
    });
    const group = groups.find((entry) => entry.groupIndex === 1);
    expect(group).toBeDefined();
    expect(group?.slots.map((slot) => slot.index)).toEqual([
      -1, -2, 7, 8, 9,
    ]);
    expect(group?.slots.map((slot) => slot.char)).toEqual(['', '', 'K', 'K', 'K']);
  });

  it('limits the number of visible groups', () => {
    const groups = buildGroupViews({
      scheduled: scheduled(50),
      outcomes: [],
      currentGroupIndex: 9,
      groupWindow: 3,
    });
    expect(groups.map((group) => group.groupIndex)).toEqual([7, 8, 9]);
    expect(groups[2].current).toBe(true);
  });

  it('shows the current and previous group', () => {
    const groups = buildGroupViews({
      scheduled: scheduled(50),
      outcomes: [],
      currentGroupIndex: 5,
      groupWindow: 2,
    });
    expect(groups.map((group) => group.groupIndex)).toEqual([4, 5]);
    expect(groups[1].current).toBe(true);
  });

  it('always shows a previous card and the first group', () => {
    const groups = buildGroupViews({
      scheduled: scheduled(10),
      outcomes: [],
      currentGroupIndex: 0,
      groupWindow: 2,
    });
    expect(groups.map((group) => group.groupIndex)).toEqual([-1, 0]);
    expect(groups[0].current).toBe(false);
    expect(groups[1].current).toBe(true);
  });
});
