import { NextRequest, NextResponse } from '@/lib/server/nextServerShim';
import { AuthError, checkAuthRateLimit, loginUser, sanitizeEmail } from '@/lib/server/authStore';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const ip = (req.headers.get('x-forwarded-for') || 'local').split(',')[0].trim();
    checkAuthRateLimit(`login:${ip}:${sanitizeEmail(body?.email)}`);
    const result = loginUser({
      email: body?.email,
      password: body?.password,
    });
    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'ورود انجام نشد.' },
      { status: 400 }
    );
  }
}
