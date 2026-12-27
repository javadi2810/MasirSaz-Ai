import { NextRequest, NextResponse } from '@/lib/server/nextServerShim';
import { AuthError, requireAuthUser } from '@/lib/server/authStore';

export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
  try {
    const user = requireAuthUser(req.headers.get('authorization'));
    return NextResponse.json({ user });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: 'احراز هویت ناموفق بود.' }, { status: 401 });
  }
}
