import { NextRequest, NextResponse } from '@/lib/server/nextServerShim';
import {
  extractAIConfigFromRequest,
  pruneWorkingModels,
} from '@/lib/server/aiService';
import { headersToRecord, jsonError } from '@/lib/server/http';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));

  try {
    const config = extractAIConfigFromRequest(headersToRecord(req.headers), body?.aiConfig);
    const models = Array.isArray(body?.models)
      ? body.models.filter((m: unknown): m is string => typeof m === 'string' && Boolean(m.trim()))
      : undefined;
    const result = await pruneWorkingModels(config, models);
    return NextResponse.json(result);
  } catch (err) {
    return jsonError(400, err);
  }
}
