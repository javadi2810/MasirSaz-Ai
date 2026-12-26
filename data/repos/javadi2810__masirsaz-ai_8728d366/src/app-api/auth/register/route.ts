import { NextRequest, NextResponse } from '@/lib/server/nextServerShim';
import { AuthError, checkAuthRateLimit, registerUser, sanitizeEmail } from '@/lib/server/authStore';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const ip = (req.headers.get('x-forwarded-for') || 'local').split(',')[0].trim();
    checkAuthRateLimit(`register:${ip}:${sanitizeEmail(body?.email)}`);
    const result = registerUser({
      name: body?.name,
      email: body?.email,
      password: body?.password,
      initialProjects: body?.initialProjects,
    });
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'ثبت‌نام انجام نشد.' },
      { status: 400 }
    );
  }
}
