export interface LineHighlightDiff {
  /** 1-indexed line numbers newly added in `modified` */
  added: number[];
  /** 1-indexed line numbers changed/replaced in `modified` */
  modified: number[];
}

function splitLines(text: string): string[] {
  return text.replace(/\r\n/g, '\n').split('\n');
}

/**
 * Computes 1-indexed line highlights inside `modified` compared to `original`.
 * Purely replaced blocks (adjacent remove + add) are tagged as `modified` (amber),
 * while pure insertions are tagged as `added` (emerald).
 */
export function computeLineHighlights(
  original: string,
  modified: string
): LineHighlightDiff {
  if (original === modified) {
    return { added: [], modified: [] };
  }

  const nextLines = splitLines(modified);
  if (!original.trim()) {
    const added: number[] = [];
    for (let i = 0; i < nextLines.length; i += 1) {
      if (nextLines[i].length > 0 || nextLines.length === 1) {
        added.push(i + 1);
      }
    }
    return { added, modified: [] };
  }

  const prevLines = splitLines(original);
  const n = prevLines.length;
  const m = nextLines.length;

  // Trim identical prefix & suffix to shrink DP table dramatically on large files.
  let prefix = 0;
  while (prefix < n && prefix < m && prevLines[prefix] === nextLines[prefix]) {
    prefix += 1;
  }

  let prevEnd = n;
  let nextEnd = m;
  while (
    prevEnd > prefix &&
    nextEnd > prefix &&
    prevLines[prevEnd - 1] === nextLines[nextEnd - 1]
  ) {
    prevEnd -= 1;
    nextEnd -= 1;
  }

  const aLen = prevEnd - prefix;
  const bLen = nextEnd - prefix;

  if (bLen === 0) {
    return { added: [], modified: [] };
  }

  if (aLen === 0) {
    const added: number[] = [];
    for (let j = 0; j < bLen; j += 1) {
      added.push(prefix + j + 1);
    }
    return { added, modified: [] };
  }

  // Guard memory/CPU for massive single-region rewrites: fall back to direct line comparison.
  if (aLen * bLen > 120_000) {
    const added: number[] = [];
    const changed: number[] = [];
    for (let j = 0; j < bLen; j += 1) {
      const lineNum = prefix + j + 1;
      if (j < aLen) {
        if (prevLines[prefix + j] !== nextLines[prefix + j]) {
          changed.push(lineNum);
        }
      } else {
        added.push(lineNum);
      }
    }
    return { added, modified: changed };
  }

  // Build LCS DP table on the trimmed middle slice.
  const dp: Uint32Array[] = Array.from(
    { length: aLen + 1 },
    () => new Uint32Array(bLen + 1)
  );
  for (let i = aLen - 1; i >= 0; i -= 1) {
    const row = dp[i];
    const nextRow = dp[i + 1];
    const aLine = prevLines[prefix + i];
    for (let j = bLen - 1; j >= 0; j -= 1) {
      if (aLine === nextLines[prefix + j]) {
        row[j] = nextRow[j + 1] + 1;
      } else {
        const down = nextRow[j];
        const right = row[j + 1];
        row[j] = down >= right ? down : right;
      }
    }
  }

  const ops: Array<{ kind: 'eq' | 'del' | 'add'; nextLine?: number }> = [];
  let i = 0;
  let j = 0;
  while (i < aLen && j < bLen) {
    if (prevLines[prefix + i] === nextLines[prefix + j]) {
      ops.push({ kind: 'eq', nextLine: prefix + j + 1 });
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      ops.push({ kind: 'del' });
      i += 1;
    } else {
      ops.push({ kind: 'add', nextLine: prefix + j + 1 });
      j += 1;
    }
  }
  while (i < aLen) {
    ops.push({ kind: 'del' });
    i += 1;
  }
  while (j < bLen) {
    ops.push({ kind: 'add', nextLine: prefix + j + 1 });
    j += 1;
  }

  // Group contiguous del/add hunks so replaced lines become `modified` and extra lines become `added`.
  const added: number[] = [];
  const changed: number[] = [];
  let idx = 0;
  while (idx < ops.length) {
    if (ops[idx].kind === 'eq') {
      idx += 1;
      continue;
    }
    let delCount = 0;
    const addedLines: number[] = [];
    while (idx < ops.length && ops[idx].kind !== 'eq') {
      if (ops[idx].kind === 'del') {
        delCount += 1;
      } else if (ops[idx].nextLine !== undefined) {
        addedLines.push(ops[idx].nextLine as number);
      }
      idx += 1;
    }
    for (let k = 0; k < addedLines.length; k += 1) {
      if (k < delCount) {
        changed.push(addedLines[k]);
      } else {
        added.push(addedLines[k]);
      }
    }
  }

  return { added, modified: changed };
}

export function getFirstHighlightedLine(diff?: LineHighlightDiff): number | undefined {
  if (!diff) return undefined;
  const all = [...diff.modified, ...diff.added];
  if (all.length === 0) return undefined;
  return Math.min(...all);
}
