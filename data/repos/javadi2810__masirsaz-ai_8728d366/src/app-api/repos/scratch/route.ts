import { NextRequest, NextResponse } from '@/lib/server/nextServerShim';
import { createLocalScratchWorkspace } from '@/lib/server/gitService';
import { jsonError } from '@/lib/server/http';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  try {
    const name = String(body?.name || '').trim();
    if (!name) {
      return NextResponse.json({ error: 'نام پروژه را وارد کنید.' }, { status: 400 });
    }
    const repo = await createLocalScratchWorkspace({ name, template: 'blank' });
    return NextResponse.json({ repo }, { status: 201 });
  } catch (err) {
    return jsonError(400, err);
  }
}
