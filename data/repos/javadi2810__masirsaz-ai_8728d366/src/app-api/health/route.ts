import { NextResponse } from '@/lib/server/nextServerShim';

export const runtime = 'nodejs';

export async function GET() {
  return NextResponse.json({
    ok: true,
    hasServerGeminiKey: Boolean(process.env.GEMINI_API_KEY),
  });
}
