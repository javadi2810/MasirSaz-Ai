import { NextRequest, NextResponse } from '@/lib/server/nextServerShim';
import { AuthError, loadUserProjects, requireAuthUser, saveUserProjects } from '@/lib/server/authStore';
import type { ProjectData } from '@/types';

export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
  try {
    const user = requireAuthUser(req.headers.get('authorization'));
    const projects = loadUserProjects(user.id);
    return NextResponse.json({ projects });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: 'دریافت پروژه‌ها انجام نشد.' }, { status: 400 });
  }
}

export async function PUT(req: NextRequest) {
  try {
    const user = requireAuthUser(req.headers.get('authorization'));
    const body = (await req.json().catch(() => ({}))) as { projects?: ProjectData[] };
    const saved = saveUserProjects(user.id, body?.projects || []);
    return NextResponse.json({ ok: true, count: saved.length });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'ذخیره پروژه‌ها انجام نشد.' },
      { status: 400 }
    );
  }
}
