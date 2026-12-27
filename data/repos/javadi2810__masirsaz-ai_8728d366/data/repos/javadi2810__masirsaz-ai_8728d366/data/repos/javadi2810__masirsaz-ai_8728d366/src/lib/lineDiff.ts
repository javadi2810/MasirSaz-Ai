export type DiffLineKind = 'same' | 'add' | 'remove';

export interface DiffLine {
  kind: DiffLineKind;
  oldLine?: number;
  newLine?: number;
  text: string;
}

export interface LineDiffResult {
  lines: DiffLine[];
  added: number;
  removed: number;
  hasChanges: boolean;
}

const MAX_LCS_CELLS = 450_000;

/**
 * Computes a clean line-by-line diff suitable for VS Code-style previews.
 * Uses LCS for typical source files and falls back to prefix/suffix trimming
 * for very large files to keep the UI responsive.
 */
export function computeLineDiff(oldText: string, newText: string): LineDiffResult {
  if (oldText === newText) {
    const split = oldText ? oldText.split('\n') : [];
    return {
      lines: split.map((text, idx) => ({
        kind: 'same',
        oldLine: idx + 1,
        newLine: idx + 1,
        text,
      })),
      added: 0,
      removed: 0,
      hasChanges: false,
    };
  }

  const a = oldText.length === 0 ? [] : oldText.replace(/\r\n/g, '\n').split('\n');
  const b = newText.length === 0 ? [] : newText.replace(/\r\n/g, '\n').split('\n');

  let prefix = 0;
  while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) {
    prefix += 1;
  }

  let aEnd = a.length;
  let bEnd = b.length;
  while (aEnd > prefix && bEnd > prefix && a[aEnd - 1] === b[bEnd - 1]) {
    aEnd -= 1;
    bEnd -= 1;
  }

  const lines: DiffLine[] = [];
  for (let i = 0; i < prefix; i++) {
    lines.push({ kind: 'same', oldLine: i + 1, newLine: i + 1, text: a[i] });
  }

  const midA = a.slice(prefix, aEnd);
  const midB = b.slice(prefix, bEnd);
  let added = 0;
  let removed = 0;

  if (midA.length * midB.length <= MAX_LCS_CELLS && midA.length > 0 && midB.length > 0) {
    const m = midA.length;
    const n = midB.length;
    const dp: Int32Array[] = Array.from({ length: m + 1 }, () => new Int32Array(n + 1));

    for (let i = m - 1; i >= 0; i--) {
      const row = dp[i];
      const nextRow = dp[i + 1];
      for (let j = n - 1; j >= 0; j--) {
        if (midA[i] === midB[j]) {
          row[j] = nextRow[j + 1] + 1;
        } else {
          row[j] = nextRow[j] >= row[j + 1] ? nextRow[j] : row[j + 1];
        }
      }
    }

    let i = 0;
    let j = 0;
    while (i < m && j < n) {
      if (midA[i] === midB[j]) {
        lines.push({
          kind: 'same',
          oldLine: prefix + i + 1,
          newLine: prefix + j + 1,
          text: midA[i],
        });
        i += 1;
        j += 1;
      } else if (dp[i + 1][j] >= dp[i][j + 1]) {
        lines.push({ kind: 'remove', oldLine: prefix + i + 1, text: midA[i] });
        removed += 1;
        i += 1;
      } else {
        lines.push({ kind: 'add', newLine: prefix + j + 1, text: midB[j] });
        added += 1;
        j += 1;
      }
    }
    while (i < m) {
      lines.push({ kind: 'remove', oldLine: prefix + i + 1, text: midA[i] });
      removed += 1;
      i += 1;
    }
    while (j < n) {
      lines.push({ kind: 'add', newLine: prefix + j + 1, text: midB[j] });
      added += 1;
      j += 1;
    }
  } else {
    for (let i = 0; i < midA.length; i++) {
      lines.push({ kind: 'remove', oldLine: prefix + i + 1, text: midA[i] });
      removed += 1;
    }
    for (let j = 0; j < midB.length; j++) {
      lines.push({ kind: 'add', newLine: prefix + j + 1, text: midB[j] });
      added += 1;
    }
  }

  const suffixCount = a.length - aEnd;
  for (let s = 0; s < suffixCount; s++) {
    lines.push({
      kind: 'same',
      oldLine: aEnd + s + 1,
      newLine: bEnd + s + 1,
      text: a[aEnd + s],
    });
  }

  return {
    lines,
    added,
    removed,
    hasChanges: added > 0 || removed > 0,
  };
}
