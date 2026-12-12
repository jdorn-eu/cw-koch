import { ALIGNMENT_WINDOW } from '../config';
import {
  align,
  summarizeOps,
  type AlignmentOp,
  type AlignmentSummary,
} from './aligner';

export interface ScoringOptions {
  /** Number of heard characters kept open for re-scoring. */
  windowSize?: number;
}

export interface ScoringStats {
  heard: number;
  typed: number;
  correct: number;
  wrong: number;
  omitted: number;
  /** correct / heard */
  score: number;
  /** correct / (correct + wrong) */
  attemptAccuracy: number;
}

const EMPTY_SUMMARY: AlignmentSummary = { correct: 0, wrong: 0, omitted: 0 };

/**
 * Session scorer. Heard characters are appended as audio starts; typed
 * characters are appended by the user. reconcile() re-aligns the unresolved
 * window; outcomes that leave the window are committed and never revised.
 *
 * This class is pure TypeScript: no browser APIs, clock, or storage.
 */
export class ScoringSession {
  private readonly windowSize: number;
  private readonly expected: string[] = [];
  private readonly typed: string[] = [];

  private committedExpected = 0;
  private typedCommitted = 0;
  private committedCorrect = 0;
  private committedWrong = 0;
  private committedOmitted = 0;

  private committedOps: AlignmentOp[] = [];
  private openOps: AlignmentOp[] = [];
  private openSummary: AlignmentSummary = { ...EMPTY_SUMMARY };

  private finalized = false;

  constructor(options: ScoringOptions = {}) {
    const windowSize = options.windowSize ?? ALIGNMENT_WINDOW;
    if (!Number.isInteger(windowSize) || windowSize < 1) {
      throw new RangeError('windowSize must be a positive integer.');
    }
    this.windowSize = windowSize;
  }

  addHeard(character: string): void {
    if (this.finalized) {
      throw new Error('Cannot add characters to a finalized session.');
    }
    if (character.length !== 1) {
      throw new Error('Only single characters can be added.');
    }
    this.expected.push(character);
  }

  addHeardMany(characters: readonly string[]): void {
    for (const character of characters) {
      this.addHeard(character);
    }
  }

  addTyped(character: string): boolean {
    if (this.finalized) {
      return false;
    }
    if (character.length !== 1) {
      throw new Error('Only single characters can be typed.');
    }
    // No typing ahead: never allow more typed characters than heard ones.
    if (this.typed.length >= this.expected.length) {
      return false;
    }
    this.typed.push(character);
    return true;
  }

  /**
   * Test whether adding a character would align it to an expected character at
   * or after minExpectedIndex. This is used to reject attempts to type groups
   * that are older than the current/previous group.
   */
  canAcceptTyped(character: string, minExpectedIndex = 0): boolean {
    if (this.finalized || character.length !== 1) {
      return false;
    }
    if (this.typed.length >= this.expected.length) {
      return false;
    }

    const subExpected = this.expected.slice(this.committedExpected);
    const subTyped = [...this.typed.slice(this.typedCommitted), character];
    const result = align(subTyped, subExpected);
    const candidateTypedIndex = subTyped.length - 1;
    const candidate = result.ops.find(
      (op) => op.type !== 'omitted' && op.typedIndex === candidateTypedIndex,
    );
    if (!candidate) {
      return false;
    }
    return candidate.expectedIndex + this.committedExpected >= minExpectedIndex;
  }

  reconcile(): void {
    if (this.finalized) {
      return;
    }
    this.reconcileInternal();
  }

  finalize(): void {
    if (this.finalized) {
      return;
    }
    this.reconcileInternal();
    this.commitOpen();
    this.finalized = true;
  }

  get isFinalized(): boolean {
    return this.finalized;
  }

  getExpected(): readonly string[] {
    return this.expected;
  }

  getTyped(): readonly string[] {
    return this.typed;
  }

  /** Open alignment ops with absolute expected/typed indexes. */
  getOpenOps(): readonly AlignmentOp[] {
    return this.openOps;
  }

  /** All current outcomes (committed + open), with absolute indexes. */
  getOutcomes(): readonly AlignmentOp[] {
    return [...this.committedOps, ...this.openOps];
  }

  /** Number of expected characters whose outcomes are frozen. */
  getCommittedCount(): number {
    return this.committedExpected;
  }

  /** Whether a heard character has been matched or attempted incorrectly. */
  isExpectedResolved(expectedIndex: number): boolean {
    const outcome = this.getOutcomes().find(
      (op) => op.expectedIndex === expectedIndex,
    );
    return outcome !== undefined && outcome.type !== 'omitted';
  }

  getStats(): ScoringStats {
    const correct = this.committedCorrect + this.openSummary.correct;
    const wrong = this.committedWrong + this.openSummary.wrong;
    const omitted = this.committedOmitted + this.openSummary.omitted;
    const heard = this.expected.length;
    const typed = this.typed.length;
    const attempted = correct + wrong;

    return {
      heard,
      typed,
      correct,
      wrong,
      omitted,
      score: heard === 0 ? 0 : correct / heard,
      attemptAccuracy: attempted === 0 ? 0 : correct / attempted,
    };
  }

  private reconcileInternal(): void {
    const baseExpected = this.committedExpected;
    const baseTyped = this.typedCommitted;
    const subExpected = this.expected.slice(baseExpected);
    const subTyped = this.typed.slice(baseTyped);
    const result = align(subTyped, subExpected);

    // Commit the oldest expected characters that exceed the open window.
    const commitCount = Math.max(0, subExpected.length - this.windowSize);
    const committedOps = result.ops.slice(0, commitCount);
    this.committedOps.push(...this.toAbsoluteOps(committedOps, baseExpected, baseTyped));
    this.applyCommitted(committedOps);
    this.committedExpected += commitCount;

    const openOps = result.ops.slice(commitCount).map<AlignmentOp>((op) => {
      if (op.type === 'omitted') {
        return {
          type: 'omitted',
          expectedIndex: op.expectedIndex + baseExpected,
        };
      }
      return {
        type: op.type,
        expectedIndex: op.expectedIndex + baseExpected,
        typedIndex: op.typedIndex + baseTyped,
      };
    });

    this.openOps = openOps;
    this.openSummary = summarizeOps(openOps);
  }

  private applyCommitted(ops: readonly AlignmentOp[]): void {
    for (const op of ops) {
      if (op.type === 'match') {
        this.committedCorrect += 1;
        this.typedCommitted += 1;
      } else if (op.type === 'wrong') {
        this.committedWrong += 1;
        this.typedCommitted += 1;
      } else {
        this.committedOmitted += 1;
      }
    }
  }

  private commitOpen(): void {
    this.committedOps.push(...this.openOps);
    this.applyCommitted(this.openOps);
    this.committedExpected += this.openOps.length;
    this.openOps = [];
    this.openSummary = { ...EMPTY_SUMMARY };
  }

  private toAbsoluteOps(
    ops: readonly AlignmentOp[],
    baseExpected: number,
    baseTyped: number,
  ): AlignmentOp[] {
    return ops.map<AlignmentOp>((op) => {
      if (op.type === 'omitted') {
        return {
          type: 'omitted',
          expectedIndex: op.expectedIndex + baseExpected,
        };
      }
      return {
        type: op.type,
        expectedIndex: op.expectedIndex + baseExpected,
        typedIndex: op.typedIndex + baseTyped,
      };
    });
  }
}
