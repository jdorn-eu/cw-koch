import {
  DEFAULT_PREFERENCES,
  ORDER_ID,
  PREF_STORAGE_KEY,
  STAGE_COUNT,
  snapToneHz,
  WPM_MAX,
  WPM_MIN,
} from '../config';

export const PREFERENCES_VERSION = 2 as const;

export interface Preferences {
  version: typeof PREFERENCES_VERSION;
  orderId: string;
  wpm: number;
  toneHz: number;
  kochStage: number;
}

export interface PreferenceOptions {
  orderId?: string;
  allowedOrderIds?: readonly string[];
  stageCount?: number;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function clampInteger(
  value: unknown,
  min: number,
  max: number,
  fallback: number,
): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, Math.round(value)));
}

export function createDefaultPreferences(options: PreferenceOptions = {}): Preferences {
  const orderId = options.orderId ?? ORDER_ID;
  const stageCount = options.stageCount ?? STAGE_COUNT;
  return {
    version: PREFERENCES_VERSION,
    orderId,
    wpm: DEFAULT_PREFERENCES.wpm,
    toneHz: DEFAULT_PREFERENCES.toneHz,
    kochStage: clampInteger(
      DEFAULT_PREFERENCES.kochStage,
      1,
      stageCount,
      1,
    ),
  };
}

export function sanitizePreferences(
  input: unknown,
  options: PreferenceOptions = {},
): Preferences {
  const defaults = createDefaultPreferences(options);
  if (typeof input !== 'object' || input === null) {
    return defaults;
  }

  const record = input as Record<string, unknown>;
  if (record.version !== PREFERENCES_VERSION) {
    return defaults;
  }

  const stageCount = options.stageCount ?? STAGE_COUNT;
  const defaultOrderId = options.orderId ?? ORDER_ID;
  const allowedOrderIds = options.allowedOrderIds ?? [defaultOrderId];
  const storedOrderId =
    typeof record.orderId === 'string' && allowedOrderIds.includes(record.orderId)
      ? record.orderId
      : defaultOrderId;
  const sameOrder = record.orderId === storedOrderId;

  return {
    version: PREFERENCES_VERSION,
    orderId: storedOrderId,
    wpm: clampInteger(record.wpm, WPM_MIN, WPM_MAX, defaults.wpm),
    toneHz: snapToneHz(record.toneHz, defaults.toneHz),
    kochStage: sameOrder
      ? clampInteger(record.kochStage, 1, stageCount, defaults.kochStage)
      : 1,
  };
}

export function parsePreferences(
  raw: string | null,
  options: PreferenceOptions = {},
): Preferences {
  if (raw === null || raw.trim() === '') {
    return createDefaultPreferences(options);
  }

  try {
    return sanitizePreferences(JSON.parse(raw) as unknown, options);
  } catch {
    return createDefaultPreferences(options);
  }
}

export function serializePreferences(preferences: Preferences): string {
  return JSON.stringify(preferences);
}

export function loadPreferences(
  storage: StorageLike,
  options: PreferenceOptions = {},
): Preferences {
  try {
    return parsePreferences(storage.getItem(PREF_STORAGE_KEY), options);
  } catch {
    return createDefaultPreferences(options);
  }
}

export function savePreferences(
  storage: StorageLike,
  preferences: Preferences,
): void {
  storage.setItem(PREF_STORAGE_KEY, serializePreferences(preferences));
}

export function clearPreferences(storage: StorageLike): void {
  storage.removeItem(PREF_STORAGE_KEY);
}
