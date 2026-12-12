export type AlignmentOp =
  | {
      type: 'match';
      expectedIndex: number;
      typedIndex: number;
    }
  | {
      type: 'wrong';
      expectedIndex: number;
      typedIndex: number;
    }
  | {
      type: 'omitted';
      expectedIndex: number;
    };

export interface AlignmentSummary {
  correct: number;
  wrong: number;
  omitted: number;
}

export interface AlignmentResult extends AlignmentSummary {
  ops: AlignmentOp[];
  expectedCount: number;
  typedCount: number;
}

export function summarizeOps(ops: readonly AlignmentOp[]): AlignmentSummary {
  let correct = 0;
  let wrong = 0;
  let omitted = 0;
  for (const op of ops) {
    if (op.type === 'match') {
      correct += 1;
    } else if (op.type === 'wrong') {
      wrong += 1;
    } else {
      omitted += 1;
    }
  }
  return { correct, wrong, omitted };
}

/**
 * Lowest-cost alignment of the typed stream against the expected stream.
 * Only substitutions and deletions of expected characters are allowed;
 * insertions are impossible because typed.length <= expected.length.
 *
 * On equal cost, deletions are preferred during traceback. This resolves typed
 * characters against the earliest possible expected characters.
 */
export function align(
  typed: readonly string[],
  expected: readonly string[],
): AlignmentResult {
  if (typed.length > expected.length) {
    throw new Error('Typed stream cannot be longer than the expected stream.');
  }

  const n = expected.length;
  const m = typed.length;

  if (m === 0) {
    const ops: AlignmentOp[] = expected.map((_, expectedIndex) => ({
      type: 'omitted',
      expectedIndex,
    }));
    return {
      ops,
      correct: 0,
      wrong: 0,
      omitted: n,
      expectedCount: n,
      typedCount: 0,
    };
  }

  // dp[i][j] = minimum cost to align expected[0..i) with typed[0..j).
  // j > i is impossible (it would require an insertion).
  const dp: number[][] = Array.from({ length: n + 1 }, () =>
    new Array<number>(m + 1).fill(Number.POSITIVE_INFINITY),
  );
  dp[0][0] = 0;

  for (let i = 1; i <= n; i += 1) {
    dp[i][0] = i;
    const maxJ = Math.min(i, m);
    for (let j = 1; j <= maxJ; j += 1) {
      const substitution = expected[i - 1] === typed[j - 1] ? 0 : 1;
      const diagonal = dp[i - 1][j - 1] + substitution;
      const deletion = dp[i - 1][j] + 1;
      dp[i][j] = Math.min(diagonal, deletion);
    }
  }

  const ops: AlignmentOp[] = [];
  let i = n;
  let j = m;

  while (i > 0 || j > 0) {
    if (j === 0) {
      ops.push({ type: 'omitted', expectedIndex: i - 1 });
      i -= 1;
      continue;
    }

    if (i === 0) {
      // Cannot happen when typed.length <= expected.length and the DP is valid.
      throw new Error('Alignment failed: typed characters remain without expected characters.');
    }

    const substitution = expected[i - 1] === typed[j - 1] ? 0 : 1;
    const diagonalCost = dp[i - 1][j - 1] + substitution;
    const deletionCost = dp[i - 1][j] + 1;

    if (Number.isFinite(deletionCost) && deletionCost <= diagonalCost) {
      ops.push({ type: 'omitted', expectedIndex: i - 1 });
      i -= 1;
    } else {
      ops.push({
        type: substitution === 0 ? 'match' : 'wrong',
        expectedIndex: i - 1,
        typedIndex: j - 1,
      });
      i -= 1;
      j -= 1;
    }
  }

  ops.reverse();
  const summary = summarizeOps(ops);

  return {
    ops,
    ...summary,
    expectedCount: n,
    typedCount: m,
  };
}
