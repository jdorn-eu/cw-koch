import { KOCH_ORDER, ORDER_PRESETS, REPERTOIRE } from '../config';

export class OrderValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'OrderValidationError';
  }
}

/**
 * A valid order has exactly the same membership and count as REPERTOIRE.
 * It may use any permutation.
 */
export function validateOrder(
  order: readonly string[],
  repertoire: readonly string[] = REPERTOIRE,
): void {
  if (order.length !== repertoire.length) {
    throw new OrderValidationError(
      `Order has ${order.length} characters; expected ${repertoire.length}.`,
    );
  }

  const orderSet = new Set(order);
  if (orderSet.size !== order.length) {
    throw new OrderValidationError('Order contains duplicate characters.');
  }

  const repertoireSet = new Set(repertoire);
  for (const character of order) {
    if (character.length !== 1) {
      throw new OrderValidationError(`Order contains a non-single character: ${character}`);
    }
    if (!repertoireSet.has(character)) {
      throw new OrderValidationError(`Order contains a character outside the repertoire: ${character}`);
    }
  }

  for (const character of repertoire) {
    if (!orderSet.has(character)) {
      throw new OrderValidationError(`Order is missing repertoire character: ${character}`);
    }
  }
}

export function getStageCount(order: readonly string[] = KOCH_ORDER): number {
  return order.length - 1;
}

export function assertStage(stage: number, order: readonly string[] = KOCH_ORDER): void {
  if (!Number.isInteger(stage) || stage < 1 || stage > getStageCount(order)) {
    throw new RangeError(`Stage must be an integer between 1 and ${getStageCount(order)}.`);
  }
}

/** Stage 1 = first two chars; stage N = first N + 1 chars. */
export function getActiveSet(
  order: readonly string[],
  stage: number,
): readonly string[] {
  assertStage(stage, order);
  return order.slice(0, stage + 1);
}

/** The character(s) introduced by a stage. */
export function getAddedCharacters(
  order: readonly string[],
  stage: number,
): readonly string[] {
  assertStage(stage, order);
  return stage === 1 ? order.slice(0, 2) : order.slice(stage, stage + 1);
}

// Fail fast at module load if any configured order is invalid.
for (const order of Object.values(ORDER_PRESETS)) {
  validateOrder(order);
}
validateOrder(KOCH_ORDER);
