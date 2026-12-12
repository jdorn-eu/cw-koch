import { describe, expect, it } from 'vitest';
import {
  ALIGNMENT_WINDOW,
  DEFAULT_PREFERENCES,
  CHARACTERS_PER_ROUND,
  GROUP_SIZE,
  GROUPS_PER_ROUND,
  KOCH_ORDER,
  ORDER_ID,
  OUTPUT_GAIN,
  ORDER_OPTIONS,
  ORDER_PRESETS,
  REPERTOIRE,
  STAGE_COUNT,
  TONE_AMPLITUDE,
  TONE_MAX_HZ,
  TONE_MIN_HZ,
  TONE_STEP_HZ,
  WPM_MAX,
  WPM_MIN,
  snapToneHz,
} from '../../src/lib/config';

const EXPECTED_ORDER = 'ELV0AQST2COD5/IR9GXF4NU7H,=.BKP3MYJWZ168?'.split('');

describe('config', () => {
  it('defines the fixed 41-character repertoire', () => {
    expect(REPERTOIRE).toHaveLength(41);
    expect(new Set(REPERTOIRE).size).toBe(41);
    expect(REPERTOIRE).toContain('H');
    expect(REPERTOIRE).toContain('=');
  });

  it('uses the E13 order by default', () => {
    expect(ORDER_ID).toBe('koch');
    expect(KOCH_ORDER).toEqual(EXPECTED_ORDER);
    expect(ORDER_PRESETS.koch).toEqual(EXPECTED_ORDER);
    expect(ORDER_PRESETS.lcwo).not.toEqual(EXPECTED_ORDER);
  });

  it('offers four fixed character orders', () => {
    expect(Object.keys(ORDER_PRESETS)).toEqual(['koch', 'lcwo', 'm32', 'adfgvx']);
    expect(ORDER_OPTIONS.map((option) => option.label)).toEqual([
      'E13',
      'LCWO',
      'M32',
      'ADFGVX',
    ]);
    const repertoire = [...REPERTOIRE].sort().join('');
    for (const order of Object.values(ORDER_PRESETS)) {
      expect(order).toHaveLength(41);
      expect(new Set(order).size).toBe(41);
      expect([...order].sort().join('')).toBe(repertoire);
    }
  });

  it('keeps groups fixed at five characters', () => {
    expect(GROUP_SIZE).toBe(5);
  });

  it('defines twelve-group rounds', () => {
    expect(GROUPS_PER_ROUND).toBe(12);
    expect(CHARACTERS_PER_ROUND).toBe(60);
  });

  it('derives 40 stages from 41 characters', () => {
    expect(STAGE_COUNT).toBe(40);
  });

  it('uses the expected alignment window', () => {
    expect(ALIGNMENT_WINDOW).toBe(100);
  });

  it('starts with the expected preferences', () => {
    expect(DEFAULT_PREFERENCES).toEqual({
      wpm: 12,
      toneHz: 650,
      kochStage: 1,
    });
  });

  it('keeps speed, tone, and output inside the drill limits', () => {
    expect(WPM_MIN).toBe(12);
    expect(WPM_MAX).toBe(20);
    expect(TONE_MIN_HZ).toBe(500);
    expect(TONE_MAX_HZ).toBe(800);
    expect(TONE_STEP_HZ).toBe(50);
    expect(snapToneHz(620, 650)).toBe(600);
    expect(snapToneHz(675, 650)).toBe(700);
    expect(snapToneHz(1000, 650)).toBe(800);
    expect(TONE_AMPLITUDE).toBeLessThan(1);
    expect(OUTPUT_GAIN).toBe(1);
  });
});
