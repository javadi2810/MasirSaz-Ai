import { NextRequest, NextResponse } from '@/lib/server/nextServerShim';
import { extractBearerToken, revokeSessionToken } from '@/lib/server/authStore';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  const token = extractBearerToken(req.headers.get('authorization'));
  revokeSessionToken(token);
  return NextResponse.json({ ok: true });
}
