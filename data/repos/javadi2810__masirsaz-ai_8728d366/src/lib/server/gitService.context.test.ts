import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  REPOS_BASE_DIR,
  buildCompactRepoContext,
  buildRepoContext,
  deleteClonedRepo,
  estimateTokens,
  estimateTokensFromChars,
  getContextBudget,
  invalidateRepoContextCache,
  smartChunkCode,
} from './gitService';

describe('getContextBudget', () => {
  const providers = ['custom', 'openai', 'anthropic', 'gemini', 'server_gemini', undefined];

  it('enforces safe perFileLimit and maxTotalChars floors across all providers', () => {
    for (const provider of providers) {
      for (const deep of [true, false]) {
        const b = getContextBudget(provider, deep);
        assert.ok(
          b.perFileLimit >= 150_000,
          `Expected perFileLimit >= 150_000 for ${String(provider)} (deep=${deep}), got ${b.perFileLimit}`
        );
        assert.ok(
          b.maxTotalChars >= 700_000,
          `Expected maxTotalChars >= 700_000 for ${String(provider)} (deep=${deep}), got ${b.maxTotalChars}`
        );
        assert.ok(b.maxTokensBudget >= 150_000, `Expected maxTokensBudget >= 150_000 for ${String(provider)}`);
        assert.ok(b.maxFiles > 0);
      }
    }
  });
});

describe('estimateTokens', () => {
  it('returns 0 for empty input and positive conservative estimates for text', () => {
    assert.equal(estimateTokens(''), 0);
    assert.equal(estimateTokensFromChars(0), 0);
    assert.equal(estimateTokensFromChars(-10), 0);

    const sampleCode = 'export function hello(name: string) { return `سلام ${name}`; }';
    const est = estimateTokens(sampleCode);
    assert.equal(est, estimateTokensFromChars(sampleCode.length));
    assert.ok(est > 10 && est < sampleCode.length);
  });
});

describe('smartChunkCode', () => {
  it('returns content verbatim when it fits within maxChars', () => {
    const src = 'import React from "react";\nexport const App = () => <div>Hi</div>;\n';
    const result = smartChunkCode(src, 1_000, { filePath: 'App.tsx' });
    assert.equal(result.chunked, false);
    assert.equal(result.strategy, 'verbatim');
    assert.equal(result.content, src);
    assert.equal(result.omittedChunks, 0);
    assert.equal(result.originalChars, src.length);
    assert.equal(result.keptChars, src.length);
  });

  it('preserves head imports, query-matched middle chunk, tail exports, and symbol outline for large files', () => {
    const head = [
      "import express from 'express';",
      "import { z } from 'zod';",
      'export interface ServiceConfig { port: number; timeoutMs: number; }',
      '',
    ].join('\n');

    const fillerBlocks: string[] = [];
    for (let i = 0; i < 30; i++) {
      const padding = `  const msg${i} = '${'x'.repeat(220)}';`;
      fillerBlocks.push(
        `export function fillerHelper_${i}(input: number): number {\n${padding}\n  return input + ${i};\n}\n`
      );
    }

    const queryTarget = [
      'export async function handleSpecialPaymentWebhook(orderId: string) {',
      '  // Critical query target for Smart Chunking test',
      '  const result = await fetch(`/api/payments/${orderId}`);',
      '  if (!result.ok) throw new Error("payment_failed");',
      '  return result.json();',
      '}',
      '',
    ].join('\n');

    const tail = [
      'export function finalizeServerStartup(port: number) {',
      '  return { listening: true, port };',
      '}',
      'export default finalizeServerStartup;',
    ].join('\n');

    const fullContent = [
      head,
      ...fillerBlocks.slice(0, 15),
      queryTarget,
      ...fillerBlocks.slice(15),
      tail,
    ].join('\n');

    const maxChars = 6_000;
    assert.ok(fullContent.length > maxChars, 'Fixture should exceed maxChars');

    const res = smartChunkCode(fullContent, maxChars, {
      filePath: 'src/server/bigService.ts',
      queryText: 'handleSpecialPaymentWebhook payment_failed',
    });

    assert.equal(res.chunked, true);
    assert.equal(res.strategy, 'smart_chunk');
    assert.ok(res.omittedChunks > 0, 'Expected some middle chunks to be omitted');
    assert.ok(res.content.includes("import express from 'express';"), 'Head imports must be preserved');
    assert.ok(res.content.includes('handleSpecialPaymentWebhook'), 'Query-matched middle chunk must be kept');
    assert.ok(res.content.includes('export default finalizeServerStartup;'), 'Tail exports must be preserved');
    assert.ok(res.content.includes('SMART-CHUNK'), 'Summary marker must be included');
    assert.ok(res.symbolSummary.length > 0, 'Omitted declaration symbols must be summarized');
    assert.ok(res.keptChars < fullContent.length, 'Smart chunked output must shrink oversized source');
  });

  it('handles huge files with very few lines cleanly', () => {
    const hugeSingleLine = 'a'.repeat(5_000) + 'TARGET_MIDDLE' + 'b'.repeat(5_000);
    const res = smartChunkCode(hugeSingleLine, 1_200, { filePath: 'bundle.js' });
    assert.equal(res.chunked, true);
    assert.equal(res.strategy, 'smart_chunk');
    assert.equal(res.omittedChunks, 1);
    assert.ok(res.content.includes('SMART-CHUNK'));
    assert.ok(res.content.startsWith('aaaa'));
    assert.ok(res.content.endsWith('bbbb'));
    assert.ok(res.keptChars < hugeSingleLine.length);
  });
});

describe('context caching and invalidation', () => {
  it('serves cache hits for buildRepoContext and buildCompactRepoContext and clears on invalidation', async () => {
    const repoId = `__ctx_cache_test_${Date.now()}`;
    const repoDir = path.join(REPOS_BASE_DIR, repoId);

    await fs.mkdir(path.join(repoDir, 'src'), { recursive: true });
    await fs.writeFile(
      path.join(repoDir, '.masirsaz-meta.json'),
      JSON.stringify({
        id: repoId,
        owner: 'test-owner',
        repo: 'test-repo',
        url: 'https://github.com/test-owner/test-repo',
        branch: 'main',
        headSha: 'abcdef1234567890',
        lastSyncedAt: '2026-12-25T12:00:00.000Z',
        commits: [{ hash: 'abcdef1', message: 'initial commit', date: '2026-12-25' }],
      }),
      'utf-8'
    );
    await fs.writeFile(
      path.join(repoDir, 'package.json'),
      JSON.stringify({ name: 'test-repo', version: '1.0.0' }),
      'utf-8'
    );
    await fs.writeFile(
      path.join(repoDir, 'src', 'index.ts'),
      'export const greet = (name: string) => `hello ${name}`;\n',
      'utf-8'
    );

    try {
      // Full context: miss -> hit -> bypass -> invalidated miss
      const first = await buildRepoContext(repoId, {
        queryText: 'greet',
        deep: true,
        provider: 'server_gemini',
      });
      assert.equal(first.missing, false);
      assert.equal(first.cacheHit, false);
      assert.ok((first.estimatedTokens ?? 0) > 0);
      assert.ok(first.referencedFiles.includes('src/index.ts'));

      const second = await buildRepoContext(repoId, {
        queryText: 'greet',
        deep: true,
        provider: 'server_gemini',
      });
      assert.equal(second.cacheHit, true);
      assert.equal(second.text, first.text);

      const bypassed = await buildRepoContext(repoId, {
        queryText: 'greet',
        deep: true,
        provider: 'server_gemini',
        bypassCache: true,
      });
      assert.equal(bypassed.cacheHit, false);

      invalidateRepoContextCache(repoId);
      const afterInvalidate = await buildRepoContext(repoId, {
        queryText: 'greet',
        deep: true,
        provider: 'server_gemini',
      });
      assert.equal(afterInvalidate.cacheHit, false);

      // Compact context: miss -> hit -> invalidated miss
      const compactFirst = await buildCompactRepoContext(repoId, { queryText: 'greet' });
      assert.equal(compactFirst.missing, false);
      assert.equal(compactFirst.cacheHit, false);
      assert.ok((compactFirst.estimatedTokens ?? 0) > 0);

      const compactSecond = await buildCompactRepoContext(repoId, { queryText: 'greet' });
      assert.equal(compactSecond.cacheHit, true);

      invalidateRepoContextCache(repoId);
      const compactAfter = await buildCompactRepoContext(repoId, { queryText: 'greet' });
      assert.equal(compactAfter.cacheHit, false);
    } finally {
      invalidateRepoContextCache(repoId);
      await deleteClonedRepo(repoId).catch(() => undefined);
    }
  });
});
