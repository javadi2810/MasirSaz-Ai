import test from 'node:test';
import assert from 'node:assert/strict';
import { computeLineHighlights, getFirstHighlightedLine } from './inlineDiff';

test('computeLineHighlights marks all non-empty lines as added for a new file', () => {
  const diff = computeLineHighlights('', 'line 1\n\nline 3');
  assert.deepEqual(diff.added, [1, 3]);
  assert.deepEqual(diff.modified, []);
  assert.equal(getFirstHighlightedLine(diff), 1);
});

test('computeLineHighlights separates modified lines from newly inserted lines', () => {
  const original = 'const a = 1;\nconst b = 2;\nconst c = 3;';
  const modified = 'const a = 1;\nconst b = 20;\nconst d = 4;\nconst c = 3;';
  const diff = computeLineHighlights(original, modified);
  assert.deepEqual(diff.modified, [2]);
  assert.deepEqual(diff.added, [3]);
  assert.equal(getFirstHighlightedLine(diff), 2);
});

test('computeLineHighlights returns empty sets when content is identical', () => {
  const text = 'export const ok = true;\n';
  const diff = computeLineHighlights(text, text);
  assert.deepEqual(diff.added, []);
  assert.deepEqual(diff.modified, []);
  assert.equal(getFirstHighlightedLine(diff), undefined);
});
