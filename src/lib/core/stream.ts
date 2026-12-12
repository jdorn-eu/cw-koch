import { GROUP_SIZE, REPERTOIRE } from '../config';

export type Rng = () => number;

export interface StreamCharacter {
  char: string;
  groupIndex: number;
  indexInGroup: number;
}

/** Deterministic PRNG used for tests and reproducible sessions. */
export function createSeededRng(seed: number): Rng {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/**
 * Default application RNG. Web Crypto gives uniformly distributed,
 * unpredictable 32-bit values from the operating system CSPRNG. In a
 * non-secure or very old environment, fall back to Math.random so the drill
 * still works.
 */
export function createSecureRng(): Rng {
  const cryptoApi = globalThis.crypto;
  if (typeof cryptoApi?.getRandomValues !== 'function') {
    return Math.random;
  }
  const values = new Uint32Array(1);
  return () => {
    cryptoApi.getRandomValues(values);
    return values[0] / 4_294_967_296;
  };
}

export function validateActiveSet(activeSet: readonly string[]): void {
  if (activeSet.length === 0) {
    throw new Error('Active character set must not be empty.');
  }
  const repertoire = new Set(REPERTOIRE);
  const seen = new Set<string>();
  for (const character of activeSet) {
    if (character.length !== 1 || !repertoire.has(character)) {
      throw new Error(`Character outside the fixed repertoire: ${character}`);
    }
    if (seen.has(character)) {
      throw new Error(`Duplicate character in active set: ${character}`);
    }
    seen.add(character);
  }
}

/** Uniformly pick one character from the active set. */
export function pickCharacter(activeSet: readonly string[], rng: Rng = createSecureRng()): string {
  validateActiveSet(activeSet);
  const value = rng();
  if (!Number.isFinite(value)) {
    throw new Error('RNG returned a non-finite value.');
  }
  const index = Math.min(
    Math.floor(Math.max(0, value) * activeSet.length),
    activeSet.length - 1,
  );
  return activeSet[index];
}

/** Generate one group of exactly five characters. */
export function generateGroup(
  activeSet: readonly string[],
  rng: Rng = createSecureRng(),
): string[] {
  validateActiveSet(activeSet);
  return Array.from({ length: GROUP_SIZE }, () => {
    const value = rng();
    if (!Number.isFinite(value)) {
      throw new Error('RNG returned a non-finite value.');
    }
    const index = Math.min(
      Math.floor(Math.max(0, value) * activeSet.length),
      activeSet.length - 1,
    );
    return activeSet[index];
  });
}

export function generateGroups(
  activeSet: readonly string[],
  count: number,
  rng: Rng = createSecureRng(),
): string[][] {
  if (!Number.isInteger(count) || count < 0) {
    throw new RangeError('Group count must be a non-negative integer.');
  }
  validateActiveSet(activeSet);
  return Array.from({ length: count }, () => generateGroup(activeSet, rng));
}

/** Infinite lazy group generator. */
export function* infiniteGroups(
  activeSet: readonly string[],
  rng: Rng = createSecureRng(),
): Generator<string[]> {
  validateActiveSet(activeSet);
  while (true) {
    yield generateGroup(activeSet, rng);
  }
}

/**
 * Lazy character stream with group metadata. The scheduler can pull one
 * character at a time and always knows its group position.
 */
export class GroupStream {
  private readonly activeSet: readonly string[];
  private readonly rng: Rng;
  private group: readonly string[] = [];
  private indexInGroup = 0;
  private groupIndex = 0;

  constructor(activeSet: readonly string[], rng: Rng = createSecureRng()) {
    validateActiveSet(activeSet);
    this.activeSet = activeSet;
    this.rng = rng;
    this.group = generateGroup(this.activeSet, this.rng);
  }

  nextCharacter(): StreamCharacter {
    if (this.indexInGroup >= GROUP_SIZE) {
      this.group = generateGroup(this.activeSet, this.rng);
      this.indexInGroup = 0;
      this.groupIndex += 1;
    }

    const character: StreamCharacter = {
      char: this.group[this.indexInGroup],
      groupIndex: this.groupIndex,
      indexInGroup: this.indexInGroup,
    };
    this.indexInGroup += 1;
    return character;
  }
}
