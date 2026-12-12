/**
 * Single source of truth for the drill's fixed repertoire, configurable order,
 * group size, scoring cadence, and preference ranges.
 *
 * The repertoire SET and its size (41) are fixed. Only KOCH_ORDER may be
 * replaced, and it must remain a permutation of REPERTOIRE.
 */

export const REPERTOIRE = Object.freeze(
  'KMURESNAPTLWI.JZ=FOY,VG5/Q92H38B?47C1D60X'.split(''),
) as readonly string[];

/** LCWO order. It is a permutation of REPERTOIRE. */
export const LCWO_ORDER = Object.freeze([...REPERTOIRE]) as readonly string[];

/** E13 is the standard Koch progression used by default. */
const E13_ORDER = Object.freeze(
  'ELV0AQST2COD5/IR9GXF4NU7H,=.BKP3MYJWZ168?'.split(''),
) as readonly string[];
const M32_ORDER = Object.freeze(
  'TEANOIS14RHDL25UCMW36?FYPG79/BVKJ80=XQZ.,'.split(''),
) as readonly string[];
const ADFGVX_ORDER = Object.freeze(
  'ADFGXVEL0QST2CO5/IR94NU7H,=.BKP3MYJWZ168?'.split(''),
) as readonly string[];

/**
 * Fixed Koch character orders. The four orders come from the LCWO course and
 * the cwkoch.lua trainer, filtered to the fixed 41-character repertoire.
 */
export const ORDER_PRESETS = {
  koch: E13_ORDER,
  lcwo: LCWO_ORDER,
  m32: M32_ORDER,
  adfgvx: ADFGVX_ORDER,
} as const satisfies Readonly<Record<string, readonly string[]>>;

export type OrderId = keyof typeof ORDER_PRESETS;

export const ORDER_OPTIONS = [
  { id: 'koch', label: 'E13' },
  { id: 'lcwo', label: 'LCWO' },
  { id: 'm32', label: 'M32' },
  { id: 'adfgvx', label: 'ADFGVX' },
] as const satisfies readonly { id: OrderId; label: string }[];

export const ORDER_IDS = Object.freeze(
  ORDER_OPTIONS.map((option) => option.id),
) as readonly OrderId[];

export const ORDER_ID: OrderId = 'koch';
export const KOCH_ORDER: readonly string[] = ORDER_PRESETS[ORDER_ID];

/** Groups are always five characters, followed by a 7T word gap. */
export const GROUP_SIZE = 5;

/** A round is always twelve groups. */
export const GROUPS_PER_ROUND = 12;
export const CHARACTERS_PER_ROUND = GROUPS_PER_ROUND * GROUP_SIZE;

/** Number of Koch stages for a 41-character order (stage 1 has two chars). */
export const STAGE_COUNT = KOCH_ORDER.length - 1;

/** Alignment window cap (heard characters kept open for re-scoring). */
export const ALIGNMENT_WINDOW = 100;

/**
 * Raised-cosine slope applied to every dot/dash. unixcw defaults to 5 ms;
 * 8 ms is a little softer, reducing browser key-click splatter without
 * swallowing the element plateau.
 */
export const TONE_RAMP_MS = 8;

/**
 * Peak amplitude of the synthesized carrier. The output stage runs at unity
 * gain, so 0.8 is the absolute peak sent to the device: loud, with 20% of
 * full scale left as headroom so no part of the sine can clip.
 */
export const TONE_AMPLITUDE = 0.8;
export const OUTPUT_GAIN = 1;

export const WPM_MIN = 12;
export const WPM_MAX = 20;
export const TONE_MIN_HZ = 500;
export const TONE_MAX_HZ = 800;
export const TONE_STEP_HZ = 50;

export const DEFAULT_PREFERENCES = Object.freeze({
  wpm: 12,
  toneHz: 650,
  kochStage: 1,
});

/** Clamp a tone to the allowed range and snap it to the 50 Hz detent grid. */
export function snapToneHz(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  const clamped = Math.min(TONE_MAX_HZ, Math.max(TONE_MIN_HZ, value));
  return Math.round((clamped - TONE_MIN_HZ) / TONE_STEP_HZ) * TONE_STEP_HZ + TONE_MIN_HZ;
}

export const PREF_STORAGE_KEY = 'kochdrill.prefs.v2';
export const SESSION_STORAGE_KEY = 'kochdrill.session.v2';
