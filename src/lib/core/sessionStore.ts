import {
  DEFAULT_PREFERENCES,
  ORDER_ID,
  SESSION_STORAGE_KEY,
  STAGE_COUNT,
  snapToneHz,
  WPM_MAX,
  WPM_MIN,
} from '../config';
import type { StorageLike } from './prefs';
import type { ScoringStats } from './scoring';

export const SESSION_SNAPSHOT_VERSION = 2 as const;
export type SessionRecovery = 'completed' | 'interrupted';

export interface SessionSnapshot {
  version: typeof SESSION_SNAPSHOT_VERSION;
  orderId: string;
  completed: boolean;
  stage: number;
  wpm: number;
  toneHz: number;
  startedAt: number;
  endedAt: number;
  stats: ScoringStats;
}

export interface SessionStoreOptions {
  orderId?: string;
  allowedOrderIds?: readonly string[];
  stageCount?: number;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function nonNegativeInteger(value: unknown): number | null {
  if (!isFiniteNumber(value) || value < 0) {
    return null;
  }
  return Math.round(value);
}

function parseStats(value: unknown): ScoringStats | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const record = value as Record<string, unknown>;
  const heard = nonNegativeInteger(record.heard);
  const typed = nonNegativeInteger(record.typed);
  const correct = nonNegativeInteger(record.correct);
  const wrong = nonNegativeInteger(record.wrong);
  const omitted = nonNegativeInteger(record.omitted);
  if (
    heard === null ||
    typed === null ||
    correct === null ||
    wrong === null ||
    omitted === null
  ) {
    return null;
  }

  return {
    heard,
    typed,
    correct,
    wrong,
    omitted,
    score: heard === 0 ? 0 : correct / heard,
    attemptAccuracy: correct + wrong === 0 ? 0 : correct / (correct + wrong),
  };
}

function clampInteger(value: unknown, min: number, max: number): number | null {
  if (!isFiniteNumber(value)) {
    return null;
  }
  return Math.min(max, Math.max(min, Math.round(value)));
}

export function parseSessionSnapshot(
  raw: string | null,
  options: SessionStoreOptions = {},
): SessionSnapshot | null {
  if (raw === null || raw.trim() === '') {
    return null;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }

  if (typeof parsed !== 'object' || parsed === null) {
    return null;
  }
  const record = parsed as Record<string, unknown>;
  const defaultOrderId = options.orderId ?? ORDER_ID;
  const allowedOrderIds = options.allowedOrderIds ?? [defaultOrderId];
  const orderId =
    typeof record.orderId === 'string' && allowedOrderIds.includes(record.orderId)
      ? record.orderId
      : null;
  const stageCount = options.stageCount ?? STAGE_COUNT;

  if (record.version !== SESSION_SNAPSHOT_VERSION || orderId === null) {
    return null;
  }
  if (typeof record.completed !== 'boolean') {
    return null;
  }

  const stage = clampInteger(record.stage, 1, stageCount);
  const wpm = clampInteger(record.wpm, WPM_MIN, WPM_MAX);
  if (stage === null || wpm === null) {
    return null;
  }
  const toneHz = snapToneHz(record.toneHz, DEFAULT_PREFERENCES.toneHz);

  if (
    !isFiniteNumber(record.startedAt) ||
    !isFiniteNumber(record.endedAt) ||
    record.startedAt < 0 ||
    record.endedAt < 0
  ) {
    return null;
  }
  const startedAt = record.startedAt;
  const endedAt = Math.max(startedAt, record.endedAt);

  const stats = parseStats(record.stats);
  if (stats === null) {
    return null;
  }

  return {
    version: SESSION_SNAPSHOT_VERSION,
    orderId,
    completed: record.completed,
    stage,
    wpm,
    toneHz,
    startedAt,
    endedAt,
    stats,
  };
}

export function loadSessionSnapshot(
  storage: StorageLike,
  options: SessionStoreOptions = {},
): SessionSnapshot | null {
  try {
    return parseSessionSnapshot(storage.getItem(SESSION_STORAGE_KEY), options);
  } catch {
    return null;
  }
}

export function saveSessionSnapshot(
  storage: StorageLike,
  snapshot: SessionSnapshot,
): boolean {
  try {
    storage.setItem(SESSION_STORAGE_KEY, JSON.stringify(snapshot));
    return true;
  } catch {
    return false;
  }
}

export function clearSessionSnapshot(storage: StorageLike): void {
  try {
    storage.removeItem(SESSION_STORAGE_KEY);
  } catch {
    // Storage may be unavailable or full.
  }
}
