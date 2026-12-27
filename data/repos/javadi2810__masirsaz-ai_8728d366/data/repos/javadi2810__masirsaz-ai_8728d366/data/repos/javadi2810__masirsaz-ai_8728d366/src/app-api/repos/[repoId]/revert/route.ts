import { NextRequest, NextResponse } from '@/lib/server/nextServerShim';
import { revertRepoFile } from '@/lib/server/repoEditorService';
import { jsonError } from '@/lib/server/http';

export const runtime = 'nodejs';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ repoId: string }> }
) {
  const params = await context.params;
  const body = await req.json().catch(() => ({}));

  try {
    const relPath = String(body?.path || '').trim();
    if (!relPath) {
      return NextResponse.json({ error: 'مسیر فایل مشخص نشده است.' }, { status: 400 });
    }
    const result = await revertRepoFile(String(params.repoId), relPath);
    return NextResponse.json(result);
  } catch (err) {
    return jsonError(400, err);
  }
}
