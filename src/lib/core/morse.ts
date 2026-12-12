/**
 * International Morse code for the fixed 41-character repertoire.
 * All characters in REPERTOIRE (and no others) must have an entry here.
 */

const CODES: Readonly<Record<string, string>> = Object.freeze({
  A: '.-',
  B: '-...',
  C: '-.-.',
  D: '-..',
  E: '.',
  F: '..-.',
  G: '--.',
  H: '....',
  I: '..',
  J: '.---',
  K: '-.-',
  L: '.-..',
  M: '--',
  N: '-.',
  O: '---',
  P: '.--.',
  Q: '--.-',
  R: '.-.',
  S: '...',
  T: '-',
  U: '..-',
  V: '...-',
  W: '.--',
  X: '-..-',
  Y: '-.--',
  Z: '--..',
  '0': '-----',
  '1': '.----',
  '2': '..---',
  '3': '...--',
  '4': '....-',
  '5': '.....',
  '6': '-....',
  '7': '--...',
  '8': '---..',
  '9': '----.',
  '.': '.-.-.-',
  ',': '--..--',
  '/': '-..-.',
  '?': '..--..',
  '=': '-...-',
});

export const MORSE_CODES: Readonly<Record<string, string>> = CODES;

export function normalizeCharacter(character: string): string {
  return character.toUpperCase();
}

export function getMorseCode(character: string): string | undefined {
  return CODES[normalizeCharacter(character)];
}

export function hasMorseCode(character: string): boolean {
  return getMorseCode(character) !== undefined;
}
