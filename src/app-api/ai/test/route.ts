import { NextRequest, NextResponse } from '@/lib/server/nextServerShim';
import {
  AIConnectionTestError,
  extractAIConfigFromRequest,
  testAIConnectionWithDetails,
} from '@/lib/server/aiService';
import { headersToRecord, jsonError } from '@/lib/server/http';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));

  try {
    const config = extractAIConfigFromRequest(headersToRecord(req.headers), body?.aiConfig);
    const result = await testAIConnectionWithDetails(config);
    return NextResponse.json(result);
  } catch (err) {
    if (
      err instanceof AIConnectionTestError &&
      (err.suggestedModels?.length || err.discoveredModels?.length)
    ) {
      return NextResponse.json(
        {
          error: err.message,
          ...(err.suggestedModels?.length ? { suggestedModels: err.suggestedModels } : {}),
          ...(err.discoveredModels?.length ? { discoveredModels: err.discoveredModels } : {}),
          ...(err.freeModels?.length ? { freeModels: err.freeModels } : {}),
          ...(err.totalModelsCount ? { totalModelsCount: err.totalModelsCount } : {}),
          ...(err.baseUrlUsed ? { baseUrlUsed: err.baseUrlUsed } : {}),
        },
        { status: 400 }
      );
    }
    return jsonError(400, err);
  }
}
