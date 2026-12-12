import { GROUP_SIZE } from '../config';
import type { ScheduledCharacter } from '../audio/types';
import type { AlignmentOp } from '../core/aligner';

export type SlotStatus = 'pending' | 'correct' | 'wrong';

export interface SlotView {
  index: number;
  char: string;
  status: SlotStatus;
  revealed: boolean;
}

export interface GroupView {
  groupIndex: number;
  slots: SlotView[];
  current: boolean;
}

export interface GroupViewInput {
  scheduled: readonly ScheduledCharacter[];
  outcomes: readonly AlignmentOp[];
  currentGroupIndex: number;
  groupWindow?: number;
}

/**
 * Build the two-card group view. Correct and wrong typed slots reveal the
 * expected character; everything else is a plain dot. Omitted and pending
 * characters are never distinguished in the UI.
 */
function emptySlots(): SlotView[] {
  return Array.from({ length: GROUP_SIZE }, (_, slotIndex) => ({
    index: -1 - slotIndex,
    char: '',
    status: 'pending' as const,
    revealed: false,
  }));
}

export function buildGroupViews(input: GroupViewInput): GroupView[] {
  const groupWindow = Math.max(1, Math.floor(input.groupWindow ?? 2));

  if (input.scheduled.length === 0) {
    const current = Math.max(0, input.currentGroupIndex);
    const previous = Math.max(-1, current - 1);
    return [previous, current].map((groupIndex) => ({
      groupIndex,
      slots: emptySlots(),
      current: groupIndex === current,
    }));
  }

  const outcomeByExpected = new Map<number, AlignmentOp>();
  for (const outcome of input.outcomes) {
    if (outcome.type === 'match' || outcome.type === 'wrong') {
      outcomeByExpected.set(outcome.expectedIndex, outcome);
    }
  }

  const maxGroup = input.scheduled[input.scheduled.length - 1].groupIndex;
  const current = Math.max(0, input.currentGroupIndex);
  const endGroup = Math.min(maxGroup, current);
  const minGroup = Math.max(-1, endGroup - groupWindow + 1);
  const groups = new Map<number, SlotView[]>();

  for (const event of input.scheduled) {
    if (event.groupIndex < minGroup || event.groupIndex > maxGroup) {
      continue;
    }

    if (event.indexInGroup < 0 || event.indexInGroup >= GROUP_SIZE) {
      continue;
    }

    let slots = groups.get(event.groupIndex);
    if (!slots) {
      slots = emptySlots();
      groups.set(event.groupIndex, slots);
    }

    const outcome = outcomeByExpected.get(event.index);
    const status: SlotStatus =
      outcome?.type === 'match' ? 'correct' : outcome?.type === 'wrong' ? 'wrong' : 'pending';

    slots[event.indexInGroup] = {
      index: event.index,
      char: event.char,
      status,
      revealed: status !== 'pending',
    };
  }

  const result: GroupView[] = [];
  for (let groupIndex = minGroup; groupIndex <= endGroup; groupIndex += 1) {
    const slots = groups.get(groupIndex) ?? emptySlots();
    result.push({
      groupIndex,
      slots,
      current: groupIndex === current,
    });
  }

  return result;
}
