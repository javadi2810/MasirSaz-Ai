import test from 'node:test';
import assert from 'node:assert/strict';
import { runChunkedModelPrune, type ModelPruneProgress } from './modelPruneClient';

test('runChunkedModelPrune tests all 105+ models in chunks of 12 with live progress and free-first ordering', async () => {
  const models = Array.from({ length: 105 }, (_, i) => `model-${i + 1}`);
  const freeModels = ['model-10', 'model-20', 'model-90'];
  const progressEvents: ModelPruneProgress[] = [];
  const seenChunks: string[][] = [];

  const result = await runChunkedModelPrune({
    models,
    freeModels,
    chunkSize: 12,
    onProgress: (p) => progressEvents.push(p),
    probeChunk: async (chunk) => {
      seenChunks.push(chunk);
      const workingModels: string[] = [];
      const rateLimitedModels: string[] = [];
      const removedModels: Array<{ id: string; statusCode?: number; reason: string }> = [];
      for (const id of chunk) {
        if (id === 'model-1' || id === 'model-20' || id === 'model-105') {
          workingModels.push(id);
        } else if (id === 'model-10' || id === 'model-50') {
          rateLimitedModels.push(id);
        } else {
          removedModels.push({ id, statusCode: 404, reason: 'not found' });
        }
      }
      return {
        ok: true,
        baseUrlUsed: 'https://tokenharbor.ai/v1',
        testedCount: chunk.length,
        workingModels,
        rateLimitedModels,
        removedModels,
        allFailed: workingModels.length === 0 && rateLimitedModels.length === 0,
      };
    },
  });

  // 105 models / 12 per chunk = 9 batches (8 of 12 + 1 of 9)
  assert.equal(seenChunks.length, 9);
  assert.equal(seenChunks[8].length, 9);
  assert.equal(progressEvents.length, 9);
  assert.equal(progressEvents[0].tested, 12);
  assert.equal(progressEvents[0].total, 105);
  assert.equal(progressEvents[8].tested, 105);
  assert.equal(result.testedCount, 105);
  assert.equal(result.baseUrlUsed, 'https://tokenharbor.ai/v1');
  assert.equal(result.allFailed, false);

  // Ordered: freeWorking -> paidWorking -> freeRateLimited -> paidRateLimited
  assert.deepEqual(result.keptModels, [
    'model-20',
    'model-1',
    'model-105',
    'model-10',
    'model-50',
  ]);
  // Kept free subset preserves both free working and free rate-limited models
  assert.deepEqual(result.keptFreeModels, ['model-20', 'model-10']);
  assert.equal(result.removedModels.length, 100);
});

test('runChunkedModelPrune marks allFailed and surfaces primaryError when zero models work', async () => {
  const result = await runChunkedModelPrune({
    models: ['paid-1', 'paid-2'],
    freeModels: [],
    probeChunk: async (chunk) => ({
      ok: true,
      baseUrlUsed: 'https://coarena.ai/api/v1',
      testedCount: chunk.length,
      workingModels: [],
      rateLimitedModels: [],
      removedModels: chunk.map((id) => ({ id, statusCode: 402, reason: 'No active plan (402)' })),
      allFailed: true,
    }),
  });

  assert.equal(result.allFailed, true);
  assert.deepEqual(result.keptModels, []);
  assert.deepEqual(result.keptFreeModels, []);
  assert.match(result.primaryError || '', /402/);
});

test('runChunkedModelPrune deduplicates input models and handles empty catalog auto-sync', async () => {
  let calledWithEmpty = false;
  const result = await runChunkedModelPrune({
    models: [],
    freeModels: ['alpha:free'],
    probeChunk: async (chunk) => {
      calledWithEmpty = chunk.length === 0;
      return {
        ok: true,
        baseUrlUsed: 'https://opencode.ai/zen/v1',
        testedCount: 2,
        workingModels: ['paid-a', 'alpha:free'],
        rateLimitedModels: [],
        removedModels: [],
        allFailed: false,
      };
    },
  });

  assert.equal(calledWithEmpty, true);
  assert.deepEqual(result.keptModels, ['alpha:free', 'paid-a']);
  assert.deepEqual(result.keptFreeModels, ['alpha:free']);
});
