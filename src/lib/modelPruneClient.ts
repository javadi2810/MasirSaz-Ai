import type { PruneModelsResponse } from './api';

export interface ModelPruneProgress {
  tested: number;
  total: number;
  working: number;
  rateLimited: number;
  removed: number;
}

export interface ChunkedPruneResult {
  baseUrlUsed: string;
  testedCount: number;
  workingModels: string[];
  rateLimitedModels: string[];
  removedModels: Array<{ id: string; statusCode?: number; reason: string }>;
  /** Ordered failover queue: free working -> paid working -> free rate-limited -> paid rate-limited */
  keptModels: string[];
  /** Preserved free models subset (working + rate-limited) in priority order */
  keptFreeModels: string[];
  allFailed: boolean;
  primaryError?: string;
}

export interface ChunkedPruneOptions {
  models: string[];
  freeModels?: string[];
  chunkSize?: number;
  probeChunk: (chunk: string[]) => Promise<PruneModelsResponse>;
  onProgress?: (progress: ModelPruneProgress) => void;
}

/**
 * Tests ALL discovered models (no 150 cap!) in small sequential batches so long
 * catalogs (94, 150, 300+ models) never hit request timeouts and always report
 * live progress. Free working models are prioritized at the front of keptModels.
 */
export async function runChunkedModelPrune(
  opts: ChunkedPruneOptions
): Promise<ChunkedPruneResult> {
  const uniqueModels: string[] = [];
  const seen = new Set<string>();
  for (const m of opts.models) {
    const clean = String(m || '').trim();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    uniqueModels.push(clean);
  }

  const chunkSize = Math.max(1, Math.min(24, opts.chunkSize ?? 12));
  const freeSet = new Set((opts.freeModels || []).map((m) => m.trim()).filter(Boolean));

  const workingModels: string[] = [];
  const rateLimitedModels: string[] = [];
  const removedModels: Array<{ id: string; statusCode?: number; reason: string }> = [];
  let baseUrlUsed = '';
  let primaryError: string | undefined;

  // If caller has no saved catalog yet, let server auto-sync & probe in one call.
  if (uniqueModels.length === 0) {
    const single = await opts.probeChunk([]);
    baseUrlUsed = single.baseUrlUsed || '';
    workingModels.push(...single.workingModels);
    rateLimitedModels.push(...single.rateLimitedModels);
    removedModels.push(...single.removedModels);
    primaryError = single.primaryError;
  } else {
    const total = uniqueModels.length;
    let tested = 0;

    for (let start = 0; start < total; start += chunkSize) {
      const chunk = uniqueModels.slice(start, start + chunkSize);
      const res = await opts.probeChunk(chunk);
      if (!baseUrlUsed && res.baseUrlUsed) {
        baseUrlUsed = res.baseUrlUsed;
      }
      workingModels.push(...res.workingModels);
      rateLimitedModels.push(...res.rateLimitedModels);
      removedModels.push(...res.removedModels);
      if (!primaryError && res.primaryError) {
        primaryError = res.primaryError;
      }
      tested += res.testedCount || chunk.length;
      opts.onProgress?.({
        tested: Math.min(tested, total),
        total,
        working: workingModels.length,
        rateLimited: rateLimitedModels.length,
        removed: removedModels.length,
      });
    }
  }

  const dedupe = (list: string[]) => {
    const out: string[] = [];
    const s = new Set<string>();
    for (const item of list) {
      if (!item || s.has(item)) continue;
      s.add(item);
      out.push(item);
    }
    return out;
  };

  const uniqueWorking = dedupe(workingModels);
  const uniqueRateLimited = dedupe(rateLimitedModels);

  const freeWorking = uniqueWorking.filter((m) => freeSet.has(m));
  const paidWorking = uniqueWorking.filter((m) => !freeSet.has(m));
  const freeRateLimited = uniqueRateLimited.filter((m) => freeSet.has(m));
  const paidRateLimited = uniqueRateLimited.filter((m) => !freeSet.has(m));

  const keptModels = dedupe([
    ...freeWorking,
    ...paidWorking,
    ...freeRateLimited,
    ...paidRateLimited,
  ]);
  const keptFreeModels = dedupe([...freeWorking, ...freeRateLimited]);

  const allFailed = keptModels.length === 0;
  return {
    baseUrlUsed,
    testedCount: uniqueWorking.length + uniqueRateLimited.length + removedModels.length,
    workingModels: [...freeWorking, ...paidWorking],
    rateLimitedModels: [...freeRateLimited, ...paidRateLimited],
    removedModels,
    keptModels,
    keptFreeModels,
    allFailed,
    ...(allFailed && !primaryError && removedModels[0]?.reason
      ? { primaryError: removedModels[0].reason }
      : primaryError
      ? { primaryError }
      : {}),
  };
}
